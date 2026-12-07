import { BRAND } from '@/lib/brand';
import mongoose from 'mongoose';
import { notFound } from 'next/navigation';
import * as G from '@/components/brand/glyphs';
import { requireWorkspace, canEdit } from '@/lib/auth/guard';
import { getSettings } from '@/lib/settings';
import { TIERS } from '@/lib/rfm/tiers';
import { formatCount, formatInr, maskPhone } from '@/lib/format';
import { getBalance, getLedger } from '@/lib/loyalty/ledger';
import { rupeesFor } from '@/lib/loyalty/points';
import Customer from '@/models/Customer';
import Order from '@/models/Order';
import MessageLog from '@/models/MessageLog';
import AutomationRun from '@/models/AutomationRun';
import Automation from '@/models/Automation';
import { Badge, Card, Channel, DataTable, PageHeader, StatGrid, Status } from '@/components/ui/kit';
import { ActionForm, Dialog, Field, Input, Select, SubmitButton, btnClass } from '@/components/ui/forms';
import { adjustCustomerPoints, redeemForCustomer } from '@/app/app/loyalty/actions';
import { createPersonalDiscount } from '../actions';

export const metadata = { title: 'Customer' };
export const dynamic = 'force-dynamic';

const when = (d?: Date | null) => (d ? new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }) : '–');
const day = (d?: Date | null) => (d ? new Date(d).toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }) : '–');
const MSG_TONE = { delivered: 'success', read: 'success', replied: 'brand', sent: 'neutral', queued: 'neutral', failed: 'danger', skipped: 'warning' } as const;
const RUN_TONE = { waiting: 'neutral', running: 'brand', completed: 'success', exited: 'neutral', failed: 'danger', holdout: 'warning' } as const;

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireWorkspace();
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) notFound();
  const c = await Customer.findOne({ _id: id, workspaceId: ctx.ws }).lean();
  if (!c) notFound();
  const editable = canEdit(ctx.role);
  const who = { shop: c.shop, customerKey: c.customerKey };
  const digits = c.phone?.replace(/\D/g, '');
  const phones = digits ? [...new Set([c.phone!, digits, `+${digits}`, digits.slice(-10)])] : [];
  const subject: Record<string, unknown>[] = [{ 'subject.customerKey': c.customerKey }];
  if (phones.length) subject.push({ 'subject.phone': { $in: phones } });
  const msgOr: Record<string, unknown>[] = [{ customerKey: c.customerKey }];
  if (phones.length) msgOr.push({ to: { $in: phones } });

  const [settings, orders, messages, runs, balance, ledger] = await Promise.all([
    getSettings(ctx.workspaceId),
    Order.find({ workspaceId: ctx.ws, shop: c.shop, customerKey: c.customerKey }).sort({ placedAt: -1 }).limit(50).lean(),
    MessageLog.find({ workspaceId: ctx.ws, $or: msgOr }).sort({ sentAt: -1 }).limit(30).lean(),
    AutomationRun.find({ workspaceId: ctx.ws, $or: subject }).sort({ enteredAt: -1 }).limit(20).lean(),
    getBalance(ctx.workspaceId, who),
    getLedger(ctx.workspaceId, who, 20),
  ]);
  const automations = runs.length ? await Automation.find({ workspaceId: ctx.ws, _id: { $in: runs.map((r) => r.automationId) } }).select('name').lean() : [];
  const autoName = new Map(automations.map((a) => [String(a._id), a.name]));
  const s = c.stats;
  const cod = orders.filter((o) => o.paymentMethod === 'cod');
  const rto = orders.filter((o) => o.rto);
  const latestRisk = orders.find((o) => o.risk?.band)?.risk;
  const tier = c.rfm?.tier ? TIERS[c.rfm.tier] : null;
  const loyalty = settings.loyalty;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        icon={G.Person}
        eyebrow="Customers"
        title={c.name || 'Unnamed customer'}
        description={<>
          {(editable ? c.phone : maskPhone(c.phone)) || 'No phone'} · {(editable ? c.email : c.email ? 'email on file' : '') || 'No email'} · customer since {day(s.firstOrderAt)}
          {tier && <> · <b>{tier.label}</b>: {tier.play}</>}
        </>}
        actions={editable ? <>
          <Dialog title="Create a personal discount" description="A single-use code created in Shopify, just for this customer." trigger={<button type="button" className={btnClass('secondary', 'md')}><G.Offer className="size-3.5" />Personal discount</button>}>
            <ActionForm action={createPersonalDiscount.bind(null, id)} className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Type"><Select name="kind" options={[{ value: 'percent', label: 'Percent off' }, { value: 'fixed', label: '₹ off' }]} /></Field>
                <Field label="Value"><Input name="value" type="number" min={1} step="1" required defaultValue={10} /></Field>
              </div>
              <Field label="Valid for (days)"><Input name="days" type="number" min={1} max={365} defaultValue={14} /></Field>
              <SubmitButton>Create code</SubmitButton>
            </ActionForm>
          </Dialog>
        </> : undefined}
      />

      <StatGrid items={[
        { label: 'Lifetime value', value: formatInr(s.totalSpent ?? 0), hint: `${formatCount(s.ordersCount ?? 0)} orders` },
        { label: 'Average order', value: formatInr(s.aov ?? 0), hint: s.avgGapDays ? `orders every ${Math.round(s.avgGapDays)} days` : undefined },
        { label: 'COD / RTO', value: `${s.codOrders ?? 0} / ${s.rtoOrders ?? 0}`, tone: (s.rtoOrders ?? 0) > 0 ? 'bad' : undefined, hint: `${s.returnedOrders ?? 0} refunded` },
        { label: 'Risk', value: latestRisk?.band ? latestRisk.band[0]!.toUpperCase() + latestRisk.band.slice(1) : (s.rtoOrders ?? 0) >= 2 ? 'High' : 'No flags', tone: latestRisk?.band === 'high' || (s.rtoOrders ?? 0) >= 2 ? 'bad' : undefined, hint: latestRisk?.reasons?.slice(0, 2).join(', ') || (rto.length ? `${rto.length} RTO in recent orders` : undefined) },
      ]} />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-5">
          <Card title="Orders" description={`${formatCount(orders.length)} most recent${cod.length ? ` · ${cod.length} COD` : ''}`} pad={false}>
            {orders.length === 0 ? <p className="px-5 py-8 text-center text-[13px] text-ink-3">No orders found for this customer.</p> : (
              <ol>
                {orders.map((o) => (
                  <li key={String(o._id)} className="border-b border-line px-5 py-3.5 last:border-0">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="num text-[13.5px] font-semibold">{formatInr(o.total)}</span>
                      <span className="text-[12.5px] text-ink-3">{when(o.placedAt)}</span>
                      <Badge tone={o.paymentMethod === 'cod' ? 'warning' : 'neutral'}>{o.paymentMethod === 'cod' ? 'COD' : o.paymentMethod === 'prepaid' ? 'Prepaid' : 'Unknown'}</Badge>
                      {o.cancelledAt && <Badge tone="danger">Cancelled</Badge>}
                      {o.rto && <Badge tone="danger">RTO</Badge>}
                      {o.refundedTotal > 0 && <Badge tone="warning">Refunded {formatInr(o.refundedTotal)}</Badge>}
                      {o.codConfirmation?.status && <Badge tone={o.codConfirmation.status === 'confirmed' ? 'success' : o.codConfirmation.status === 'pending' ? 'info' : 'danger'}>COD {o.codConfirmation.status.replace('_', ' ')}</Badge>}
                      {o.discountCodes?.length ? <span className="font-mono text-[11.5px] text-ink-3">{o.discountCodes.join(', ')}</span> : null}
                      <span className="ml-auto text-[12px] text-ink-3">{[o.shipping?.city, o.shipping?.pincode].filter(Boolean).join(' · ')}</span>
                    </div>
                    {o.lineItems?.length ? (
                      <p className="mt-1 text-[12.5px] text-ink-2">{o.lineItems.map((li) => `${li.qty} × ${li.title}`).join(', ')}</p>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
          </Card>

          <Card title="Messages" description={`WhatsApp, email and SMS sent through ${BRAND.name}`} pad={false}>
            <DataTable
              rows={messages}
              rowKey={(m) => String(m._id)}
              empty="No messages sent to this customer yet."
              columns={[
                { key: 'w', label: 'Sent', render: (m) => <span className="whitespace-nowrap text-ink-2">{when(m.sentAt)}</span> },
                { key: 'c', label: 'Channel', render: (m) => <Channel name={m.channel} /> },
                { key: 't', label: 'Message', render: (m) => <span className="line-clamp-1">{m.template ?? m.body ?? '—'}</span> },
                { key: 's', label: 'Status', render: (m) => <Status tone={MSG_TONE[m.status] ?? 'neutral'}>{m.status}</Status> },
              ]}
            />
          </Card>

          <Card title="Journeys" pad={false}>
            <DataTable
              rows={runs}
              rowKey={(r) => String(r._id)}
              empty="This customer hasn’t entered any journey."
              columns={[
                { key: 'a', label: 'Journey', render: (r) => autoName.get(String(r.automationId)) ?? 'Deleted journey' },
                { key: 'e', label: 'Entered', render: (r) => <span className="text-ink-2">{when(r.enteredAt)}</span> },
                { key: 's', label: 'Status', render: (r) => <Status tone={RUN_TONE[r.status] ?? 'neutral'}>{r.status}</Status> },
                { key: 'c', label: 'Converted', align: 'right', render: (r) => (r.converted?.value ? formatInr(r.converted.value) : '–') },
              ]}
            />
          </Card>
        </div>

        <aside className="flex flex-col gap-5">
          <Card title="Loyalty" action={<G.Loyalty className="size-4 text-ink-3" />}>
            {!loyalty.enabled && <p className="mb-3 rounded-lg bg-surface-2 px-3 py-2 text-[12.5px] text-ink-3">The program is off. Turn it on in Loyalty to earn points on new orders.</p>}
            <p className="num text-[28px] font-semibold tracking-[-0.02em]">{formatCount(balance)} <span className="text-[13px] font-normal text-ink-3">points</span></p>
            <p className="num text-[12.5px] text-ink-3">worth {formatInr(rupeesFor(balance, loyalty))} · minimum redemption {formatCount(loyalty.minRedeem)}</p>
            {editable && (
              <div className="mt-4 flex flex-wrap gap-2">
                <Dialog title="Redeem points" description={`Creates a single-use Shopify code worth ₹${loyalty.rupeePerPoint} per point.`} trigger={<button type="button" disabled={!loyalty.enabled || balance < loyalty.minRedeem} className={btnClass('primary', 'sm')}>Redeem</button>}>
                  <ActionForm action={redeemForCustomer.bind(null, id)} className="flex flex-col gap-4">
                    <Field label="Points to redeem" hint={`Available: ${formatCount(balance)}`}><Input name="points" type="number" min={loyalty.minRedeem} max={balance} step={1} defaultValue={balance} required /></Field>
                    <SubmitButton>Create code</SubmitButton>
                  </ActionForm>
                </Dialog>
                <Dialog title="Adjust points" description="Add or remove points by hand. The reason is kept in the ledger." trigger={<button type="button" className={btnClass('secondary', 'sm')}>Adjust</button>}>
                  <ActionForm action={adjustCustomerPoints.bind(null, id)} className="flex flex-col gap-4" resetOnSuccess>
                    <Field label="Points" hint="Use a minus sign to remove, e.g. -50"><Input name="points" type="number" step={1} required /></Field>
                    <Field label="Reason"><Input name="note" required maxLength={200} placeholder="e.g. Goodwill for a delayed delivery" /></Field>
                    <SubmitButton>Save</SubmitButton>
                  </ActionForm>
                </Dialog>
              </div>
            )}
            {ledger.length > 0 && (
              <ul className="mt-4 flex flex-col divide-y divide-line border-t border-line">
                {ledger.map((e) => (
                  <li key={String(e._id)} className="flex items-baseline gap-2 py-2 text-[12.5px]">
                    <span className={`num w-14 shrink-0 font-semibold ${e.points >= 0 ? 'text-success-text' : 'text-danger'}`}>{e.points >= 0 ? '+' : ''}{formatCount(e.points)}</span>
                    <span className="min-w-0 flex-1 text-ink-2">{e.kind === 'redeem' ? `Redeemed · ${e.code}` : e.note ?? e.by?.label ?? e.kind}</span>
                    <span className="shrink-0 text-ink-3">{day(e.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Profile">
            <dl className="grid grid-cols-[110px_1fr] gap-y-2 text-[12.5px]">
              <dt className="text-ink-3">Store</dt><dd className="truncate font-mono">{c.shop}</dd>
              <dt className="text-ink-3">Group</dt><dd>{tier ? <Badge><span className="size-1.5 rounded-full" style={{ background: tier.color }} />{tier.label}</Badge> : 'Not scored yet'}</dd>
              <dt className="text-ink-3">RFM</dt><dd className="num">{c.rfm ? `R${c.rfm.r} F${c.rfm.f} M${c.rfm.m}` : '–'}</dd>
              <dt className="text-ink-3">First order</dt><dd>{day(s.firstOrderAt)}</dd>
              <dt className="text-ink-3">Last order</dt><dd>{day(s.lastOrderAt)}</dd>
              <dt className="text-ink-3">Discounted</dt><dd className="num">{s.discountedOrders ?? 0} orders</dd>
            </dl>
          </Card>
        </aside>
      </div>
    </div>
  );
}
