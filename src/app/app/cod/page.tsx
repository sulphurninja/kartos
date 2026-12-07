import Link from 'next/link';
import { ExternalLink } from 'lucide-react';
import { IntegrationLogo } from '@/components/brand/IntegrationLogo';
import * as G from '@/components/brand/glyphs';
import { requireWorkspace, canAdmin, canEdit } from '@/lib/auth/guard';
import { getSettings } from '@/lib/settings';
import { listStatuses } from '@/lib/integrations/store';
import { formatCount, formatInr, maskPhone } from '@/lib/format';
import { RANGES, ago, parseRange, pct, qs } from '@/lib/checkout/range';
import { MIN_SHIPPED, DEFAULT_EXPORT_RATE, pincodeTable, type PincodeRow } from '@/lib/cod/pincodes';
import Store from '@/models/Store';
import Order from '@/models/Order';
import Customer from '@/models/Customer';
import Automation from '@/models/Automation';
import { Badge, Button, Card, DataTable, EmptyState, Notice, PageHeader, StatGrid, cx, type Column, type Tone } from '@/components/ui/kit';
import { ActionButton, ActionForm, Field, Input, SubmitButton, Switch, Textarea, btnClass } from '@/components/ui/forms';
import { Details, HowItWorks, Hl, Term } from '@/components/ui/story';
import { answerCod, blockPincodes, saveCodSettings, setPincodeBlocked, setupCodJourney } from './actions';

export const metadata = { title: 'COD & RTO' };
export const dynamic = 'force-dynamic';

const QUEUE_DAYS = 14;
const CONF: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Waiting for reply', tone: 'warning' },
  no_response: { label: 'No reply', tone: 'danger' },
  confirmed: { label: 'Confirmed', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};
const BAND: Record<string, Tone> = { high: 'danger', medium: 'warning', low: 'success' };

interface MixRow {
  _id: string;
  orders: number; value: number; cancelled: number; shipped: number; rto: number;
  asked: number; confirmed: number; codCancelled: number; codCancelledValue: number; noResponse: number;
}

export default async function CodPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const ctx = await requireWorkspace();
  const range = parseRange((await searchParams).range);
  const ws = ctx.ws;

  const [stores, statuses, settings, journey] = await Promise.all([
    Store.find({ workspaceId: ws, uninstalledAt: { $exists: false } }).select('shop').lean(),
    listStatuses(ctx.workspaceId),
    getSettings(ctx.workspaceId),
    Automation.findOne({ workspaceId: ws, preset: 'cod_confirmation' }).select('_id status').lean(),
  ]);
  const zaptick = !!statuses.zaptick?.connected;
  const gokwik = !!statuses.gokwik?.connected;
  const shiprocket = !!statuses.shiprocket?.connected;
  const cod = settings.cod;

  if (!stores.length) {
    return (
      <div>
        <PageHeader icon={G.Cod} title="COD & RTO" description="Confirm cash orders before they ship, score their risk, and stop parcels coming back." />
        <Card>
          <EmptyState
            icon={G.Cod}
            title="Connect Shopify to manage COD orders"
            body="Cash-on-delivery orders, their risk scores and RTO history all come from your store’s orders."
            steps={[
              { label: 'Connect your Shopify store', href: '/app/settings?tab=store' },
              { label: 'Connect Zaptick to send WhatsApp confirmations', href: '/app/integrations', done: zaptick },
            ]}
          />
        </Card>
      </div>
    );
  }

  /* ── KPIs ────────────────────────────────────────────────────── */
  const shippedExpr = { $or: [{ $eq: ['$fulfillmentStatus', 'fulfilled'] }, { $eq: ['$rto', true] }, { $gt: ['$deliveredAt', null] }] };
  const mix = await Order.aggregate<MixRow>([
    { $match: { workspaceId: ws, placedAt: { $gte: range.from } } },
    { $group: {
      _id: '$paymentMethod',
      orders: { $sum: 1 },
      value: { $sum: '$total' },
      cancelled: { $sum: { $cond: [{ $gt: ['$cancelledAt', null] }, 1, 0] } },
      shipped: { $sum: { $cond: [shippedExpr, 1, 0] } },
      rto: { $sum: { $cond: ['$rto', 1, 0] } },
      asked: { $sum: { $cond: [{ $gt: ['$codConfirmation.status', null] }, 1, 0] } },
      confirmed: { $sum: { $cond: [{ $eq: ['$codConfirmation.status', 'confirmed'] }, 1, 0] } },
      codCancelled: { $sum: { $cond: [{ $eq: ['$codConfirmation.status', 'cancelled'] }, 1, 0] } },
      codCancelledValue: { $sum: { $cond: [{ $eq: ['$codConfirmation.status', 'cancelled'] }, '$total', 0] } },
      noResponse: { $sum: { $cond: [{ $eq: ['$codConfirmation.status', 'no_response'] }, 1, 0] } },
    } },
  ]);
  const m = (k: string) => mix.find((x) => x._id === k);
  const codM = m('cod');
  const preM = m('prepaid');
  const allOrders = mix.reduce((s, x) => s + x.orders, 0);
  const codOrders = codM?.orders ?? 0;
  const answered = (codM?.confirmed ?? 0) + (codM?.codCancelled ?? 0);
  const saved = (codM?.codCancelled ?? 0) * cod.rtoCost;
  const lost = (codM?.rto ?? 0) * cod.rtoCost;

  /* ── Queues ──────────────────────────────────────────────────── */
  const [queue, risky, pins] = await Promise.all([
    Order.find({
      workspaceId: ws, paymentMethod: 'cod', cancelledAt: null,
      'codConfirmation.status': { $in: ['pending', 'no_response'] },
      fulfillmentStatus: { $nin: ['fulfilled'] },
      placedAt: { $gte: new Date(Date.now() - QUEUE_DAYS * 86_400_000) },
    }).sort({ placedAt: -1 }).limit(50)
      .select('orderId orderName shop customerKey total placedAt risk codConfirmation shipping').lean(),
    Order.find({ workspaceId: ws, paymentMethod: 'cod', 'risk.source': 'model', 'risk.band': 'high', placedAt: { $gte: range.from } })
      .sort({ 'risk.score': -1, placedAt: -1 }).limit(25)
      .select('orderId orderName shop customerKey total placedAt risk codConfirmation cancelledAt rto shipping').lean(),
    pincodeTable(ctx.workspaceId, { days: 180, minShipped: MIN_SHIPPED, limit: 25 }),
  ]);
  const keys = [...new Set([...queue, ...risky].map((o) => o.customerKey).filter(Boolean))] as string[];
  const customers = keys.length ? await Customer.find({ workspaceId: ws, customerKey: { $in: keys } }).select('customerKey name phone').lean() : [];
  const custBy = new Map(customers.map((c) => [c.customerKey, c]));
  const blocked = new Set(cod.blockedPincodes ?? []);
  const editor = canEdit(ctx.role);
  const admin = canAdmin(ctx.role);

  type O = (typeof queue)[number] & { cancelledAt?: Date | null; rto?: boolean };
  const orderCell = (o: O) => (
    <a href={`https://${o.shop}/admin/orders/${o.orderId}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium hover:underline">
      {o.orderName ?? `#${o.orderId}`}<ExternalLink className="size-3 text-ink-4" />
    </a>
  );
  const customerCell = (o: O) => {
    const c = o.customerKey ? custBy.get(o.customerKey) : undefined;
    return (
      <span className="block min-w-0">
        <span className="block truncate">{c?.name ?? (c?.phone ? maskPhone(c.phone) : 'Unknown')}</span>
        <span className="block text-[12px] text-ink-3">{[c?.name && c.phone ? maskPhone(c.phone) : undefined, o.shipping?.pincode].filter(Boolean).join(' · ')}</span>
      </span>
    );
  };
  const riskCell = (o: O) => o.risk?.band
    ? <Badge tone={BAND[o.risk.band]}>{o.risk.band}{o.risk.score != null ? ` · ${o.risk.score}` : ''}</Badge>
    : <span className="text-ink-4">–</span>;

  const queueCols: Column<O>[] = [
    { key: 'order', label: 'Order', render: orderCell },
    { key: 'cust', label: 'Customer', render: customerCell },
    { key: 'value', label: 'Value', align: 'right', render: (o) => formatInr(o.total) },
    { key: 'risk', label: 'Risk', render: riskCell },
    { key: 'status', label: 'Status', render: (o) => (
      <span className="flex flex-col">
        <Badge tone={CONF[o.codConfirmation?.status ?? '']?.tone} dot>{CONF[o.codConfirmation?.status ?? '']?.label ?? '–'}</Badge>
        {o.codConfirmation?.error && <span className="mt-1 max-w-[220px] text-[11.5px] text-danger">{o.codConfirmation.error}</span>}
      </span>
    ) },
    { key: 'placed', label: 'Placed', render: (o) => <span className="whitespace-nowrap text-ink-3">{ago(o.placedAt)}</span> },
    { key: 'act', label: '', align: 'right', render: (o) => editor ? (
      <span className="flex justify-end gap-1.5">
        <ActionButton action={answerCod.bind(null, o.orderId, 'confirm')}>Confirm</ActionButton>
        <ActionButton action={answerCod.bind(null, o.orderId, 'cancel')} variant="danger" confirm={`Cancel ${o.orderName ?? `#${o.orderId}`} in Shopify? Stock is restocked and the shopper is not emailed.`}>Cancel</ActionButton>
      </span>
    ) : null },
  ];

  const riskCols: Column<O>[] = [
    { key: 'order', label: 'Order', render: orderCell },
    { key: 'cust', label: 'Customer', render: customerCell },
    { key: 'value', label: 'Value', align: 'right', render: (o) => formatInr(o.total) },
    { key: 'score', label: 'Score', align: 'right', render: (o) => <span className="font-semibold text-danger">{o.risk?.score ?? '–'}</span> },
    { key: 'why', label: 'Why', render: (o) => (
      <ul className="flex max-w-[420px] flex-wrap gap-1">
        {(o.risk?.reasons ?? []).slice(0, 3).map((r) => <li key={r} className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[11.5px] text-ink-2 ring-1 ring-line">{r}</li>)}
      </ul>
    ) },
    { key: 'outcome', label: 'Outcome', render: (o) => o.rto ? <Badge tone="danger">RTO</Badge> : o.cancelledAt ? <Badge>Cancelled</Badge> : <Badge tone={CONF[o.codConfirmation?.status ?? '']?.tone ?? 'neutral'}>{CONF[o.codConfirmation?.status ?? '']?.label ?? 'Not asked'}</Badge> },
  ];

  const pinCols: Column<PincodeRow>[] = [
    { key: 'pin', label: 'Pincode', render: (r) => <span className="num font-medium">{r.pincode}{blocked.has(r.pincode) && <Badge tone="danger" className="ml-2">Blocked</Badge>}</span> },
    { key: 'place', label: 'Area', render: (r) => <span className="text-ink-2">{[r.city, r.state].filter(Boolean).join(', ') || '–'}</span> },
    { key: 'orders', label: 'Orders', align: 'right', render: (r) => formatCount(r.orders) },
    { key: 'cod', label: 'COD', align: 'right', render: (r) => pct(r.codOrders, r.orders) },
    { key: 'rto', label: 'RTO', align: 'right', render: (r) => <span className={cx(r.rate >= DEFAULT_EXPORT_RATE && 'font-semibold text-danger')}>{pct(r.rto, r.shipped)} <span className="font-normal text-ink-3">({r.rto}/{r.shipped})</span></span> },
    { key: 'act', label: '', align: 'right', render: (r) => admin
      ? blocked.has(r.pincode)
        ? <ActionButton action={setPincodeBlocked.bind(null, r.pincode, false)}>Unblock</ActionButton>
        : <ActionButton action={setPincodeBlocked.bind(null, r.pincode, true)} variant="danger">Block COD</ActionButton>
      : null },
  ];

  const journeyLive = journey?.status === 'active';
  const anyCod = codOrders > 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        icon={G.Cod}
        title="COD & RTO"
        description={anyCod
          ? <>In the last {range.label}, <Hl>{pct(codOrders, allOrders)}</Hl> of orders were cash on delivery. <Hl tone={(codM?.rto ?? 0) ? 'bad' : 'neutral'}>{formatCount(codM?.rto ?? 0)}</Hl> came back as <Term means="Return to origin: the shopper refused or wasn't reachable, so the parcel came back and you paid shipping both ways.">RTO</Term>, costing about <b>{formatInr(lost)}</b>.</>
          : <>No cash-on-delivery orders in the last {range.label}.</>}
        actions={journey
          ? <Button variant={journeyLive ? 'secondary' : 'primary'} href={`/app/journeys/${String(journey._id)}`}>{journeyLive ? 'Confirmation journey' : 'Finish confirmation journey'}</Button>
          : editor && <ActionButton action={setupCodJourney} variant="primary" size="md">Set up COD confirmation</ActionButton>}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {RANGES.map((r) => (
            <Link key={r.id} href={`/app/cod${qs({ range: r.id })}`} scroll={false}
              className={cx('rounded-md px-2.5 py-1 text-[12.5px] font-medium ring-1 transition-colors', r.id === range.id ? 'bg-ink text-canvas ring-ink' : 'text-ink-2 ring-line hover:bg-surface-2')}>
              {r.label}
            </Link>
          ))}
        </div>
      </PageHeader>

      {!zaptick && (
        <Notice tone="warning" title="Connect Zaptick to send confirmations" action={<Button size="sm" href="/app/integrations">Connect</Button>}>
          COD confirmations go out as WhatsApp messages with Confirm and Cancel buttons, sent through your Zaptick account.
        </Notice>
      )}
      {zaptick && !journeyLive && (
        <Notice tone="warning" title={journey ? 'Your COD confirmation journey is not live' : 'COD orders are not being confirmed yet'}
          action={journey ? <Button size="sm" href={`/app/journeys/${String(journey._id)}`}>Open journey</Button> : editor ? <ActionButton action={setupCodJourney} variant="primary">Set up</ActionButton> : undefined}>
          Risk scores are calculated for every COD order, but shoppers aren’t asked to confirm until the journey is live.
        </Notice>
      )}
      {zaptick && journeyLive && !cod.confirm && (
        <Notice tone="neutral" title="Confirmation is switched off in COD settings">The journey is live, but the COD setting below says not to confirm new orders. Turn it on to resume.</Notice>
      )}

      <StatGrid
        items={[
          { label: 'COD share of orders', value: pct(codOrders, allOrders), hint: `${formatCount(codOrders)} of ${formatCount(allOrders)} orders` },
          { label: 'Confirmation rate', value: pct(codM?.confirmed ?? 0, codM?.asked ?? 0), hint: codM?.asked ? `${formatCount(answered)} of ${formatCount(codM.asked)} answered · ${formatCount(codM.noResponse)} no reply` : 'no confirmations sent yet' },
          { label: 'Cancelled before ship', value: formatCount(codM?.codCancelled ?? 0), tone: saved ? 'good' : undefined, hint: saved ? `~${formatInr(saved)} RTO cost avoided` : `${formatInr(codM?.codCancelledValue ?? 0)} in orders` },
          { label: 'RTO rate: COD vs prepaid', value: pct(codM?.rto ?? 0, codM?.shipped ?? 0), tone: (codM?.rto ?? 0) ? 'bad' : undefined, hint: `prepaid ${pct(preM?.rto ?? 0, preM?.shipped ?? 0)} · ~${formatInr(lost)} lost` },
        ]}
      />

      <section className="rise rise-2">
        <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">How confirmation works</h2>
        <HowItWorks
          steps={[
            { when: 'Order placed', title: 'COD order comes in', body: `From Shopify${gokwik ? ' or GoKwik' : ''}. Kartos scores its RTO risk and tags it ${'“kartos-high-risk”'} in Shopify at ${cod.highRiskScore}+.` },
            { when: 'Within a minute', title: 'WhatsApp asks to confirm', body: 'Zaptick sends your approved template with Confirm and Cancel buttons.' },
            { when: 'Shopper taps', title: 'The order updates itself', body: 'Confirm tags it kartos-cod-confirmed. Cancel cancels it in Shopify and restocks.', result: 'Cancelled orders never ship' },
            { when: cod.autoCancelHours ? `After ${cod.autoCancelHours} hours` : 'No reply', title: cod.autoCancelUnconfirmed ? 'Silence cancels' : 'Silence is flagged', body: cod.autoCancelHours ? (cod.autoCancelUnconfirmed ? 'Unanswered orders are cancelled in Shopify.' : 'Unanswered orders are tagged kartos-cod-no-response for your team to call.') : 'Expiry is off: unanswered orders stay pending.' },
          ]}
        />
        {gokwik && <p className="mt-3 text-[12.5px] text-ink-3">GoKwik decides COD availability at checkout. To stop COD on bad pincodes, block them below and upload the export to GoKwik’s pincode blocklist.</p>}
      </section>

      <Card pad={false} title="Needs confirmation" description={`COD orders waiting for an answer, last ${QUEUE_DAYS} days. Confirm or cancel on the shopper’s behalf after a call.`}>
        <DataTable
          columns={queueCols}
          rows={queue as O[]}
          rowKey={(o) => o.orderId}
          empty={<EmptyState compact icon={G.Cod} title="Nothing waiting" body={journeyLive ? 'Every recent COD order has an answer.' : 'Orders appear here once the confirmation journey asks shoppers.'} />}
        />
      </Card>

      <Card pad={false} title="High-risk COD orders" description={`Score ${cod.highRiskScore}+ in the last ${range.label}, with the reasons. Tagged kartos-high-risk in Shopify.`}>
        <DataTable
          columns={riskCols}
          rows={risky as O[]}
          rowKey={(o) => o.orderId}
          empty={<EmptyState compact icon={G.Cod} title="No high-risk orders" body={anyCod ? 'Nothing scored at or above your threshold.' : 'Scores appear as new COD orders arrive.'} />}
        />
      </Card>

      <Card pad={false} title="Pincodes by RTO"
        description={`Last 180 days, pincodes with ${MIN_SHIPPED}+ shipped orders, worst first.${shiprocket ? '' : ' Connect Shiprocket for courier-confirmed RTO.'}`}
        action={
          <div className="flex gap-2">
            <a href="/app/cod/export?format=full" className={btnClass('ghost', 'sm')}>Full CSV</a>
            <a href="/app/cod/export?format=gokwik" className={btnClass('secondary', 'sm')}><IntegrationLogo id="gokwik" size={15} className="rounded-[4px] shadow-none" />Export CSV for GoKwik</a>
          </div>
        }>
        <DataTable
          columns={pinCols}
          rows={pins}
          rowKey={(r) => r.pincode}
          empty={<p className="px-5 py-10 text-center text-[13px] text-ink-3">No pincode has {MIN_SHIPPED} shipped orders yet in the last 180 days.</p>}
        />
        <div className="border-t border-line px-5 py-4">
          <p className="text-[12.5px] text-ink-2">
            <b className="font-semibold text-ink">{formatCount(blocked.size)} blocked</b>
            {blocked.size > 0 && <span className="text-ink-3"> · {[...blocked].slice(0, 30).join(', ')}{blocked.size > 30 ? ` and ${blocked.size - 30} more` : ''}</span>}
          </p>
          <p className="mt-1 text-[12px] text-ink-3">The GoKwik export holds blocked pincodes plus any at {Math.round(DEFAULT_EXPORT_RATE * 100)}%+ RTO. Blocked pincodes also raise the risk score of new orders by 30 points.</p>
        </div>
      </Card>

      {admin && (
        <Details summary="Block pincodes in bulk" hint="Paste pincodes from your courier or GoKwik reports">
          <ActionForm action={blockPincodes} resetOnSuccess className="flex flex-col gap-3 p-6">
            <Field label="Pincodes" htmlFor="pins" hint="Six digits each, separated by commas, spaces or new lines.">
              <Textarea id="pins" name="pincodes" rows={3} placeholder="110094, 247001, 843301" />
            </Field>
            <div><SubmitButton variant="secondary">Add to blocklist</SubmitButton></div>
          </ActionForm>
        </Details>
      )}

      <Card title="COD settings" description={admin ? 'Applies to every new COD order.' : 'Only workspace admins can change these.'}>
        <ActionForm action={saveCodSettings} className="grid gap-5 md:grid-cols-2">
          <label className="flex items-start justify-between gap-4 rounded-lg p-3 ring-1 ring-line md:col-span-1">
            <span><span className="block text-[13px] font-medium">Confirm every COD order</span><span className="block text-[12px] text-ink-3">The confirmation journey asks each new COD order on WhatsApp.</span></span>
            <Switch name="confirm" defaultChecked={cod.confirm} disabled={!admin} label="Confirm every COD order" />
          </label>
          <label className="flex items-start justify-between gap-4 rounded-lg p-3 ring-1 ring-line md:col-span-1">
            <span><span className="block text-[13px] font-medium">Cancel when there’s no reply</span><span className="block text-[12px] text-ink-3">Off: unanswered orders are only tagged for a call.</span></span>
            <Switch name="autoCancelUnconfirmed" defaultChecked={!!cod.autoCancelUnconfirmed} disabled={!admin} label="Cancel when there is no reply" />
          </label>
          <Field label="No reply after (hours)" htmlFor="ach" hint="0 keeps orders pending forever.">
            <Input id="ach" name="autoCancelHours" type="number" min={0} max={168} defaultValue={cod.autoCancelHours} disabled={!admin} />
          </Field>
          <Field label="High-risk score" htmlFor="hrs" hint="Orders at or above this (0-100) are tagged kartos-high-risk.">
            <Input id="hrs" name="highRiskScore" type="number" min={10} max={100} defaultValue={cod.highRiskScore} disabled={!admin} />
          </Field>
          <Field label="Cost of one RTO (₹)" htmlFor="rtc" hint="Forward plus return shipping and handling. Used for the rupee estimates above.">
            <Input id="rtc" name="rtoCost" type="number" min={0} max={5000} defaultValue={cod.rtoCost} disabled={!admin} />
          </Field>
          {admin && <div className="flex items-end md:col-span-2"><SubmitButton>Save settings</SubmitButton></div>}
        </ActionForm>
      </Card>
    </div>
  );
}
