import { BRAND } from '@/lib/brand';
import Link from 'next/link';
import * as G from '@/components/brand/glyphs';
import { requireWorkspace, canAdmin, canEdit } from '@/lib/auth/guard';
import { getSettings } from '@/lib/settings';
import { expireLoyaltyPoints, loyaltyOverview } from '@/lib/loyalty/ledger';
import { rupeesFor } from '@/lib/loyalty/points';
import { formatCount, formatInr, maskPhone } from '@/lib/format';
import { Badge, Card, DataTable, Grid, Notice, PageHeader, StatGrid } from '@/components/ui/kit';
import { ActionButton, ActionForm, Field, Input, Select, SubmitButton, Switch } from '@/components/ui/forms';
import { Hl } from '@/components/ui/story';
import { pointsByLookup, runExpiryNow, saveProgram } from './actions';

export const metadata = { title: 'Loyalty' };
export const dynamic = 'force-dynamic';

const KIND_LABEL = { earn: 'Earned', reverse: 'Reversed', redeem: 'Redeemed', adjust: 'Adjusted', expire: 'Expired' } as const;
const monthName = (k: string) => new Date(`${k}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });

export default async function LoyaltyPage() {
  const ctx = await requireWorkspace();
  // Settle lapsed points (bounded) so balances and liability are current.
  await expireLoyaltyPoints(ctx.workspaceId, 200).catch((e) => console.error('[loyalty] expiry', e));
  const [settings, o] = await Promise.all([getSettings(ctx.workspaceId), loyaltyOverview(ctx.workspaceId)]);
  const p = settings.loyalty;
  const admin = canAdmin(ctx.role);
  const editable = canEdit(ctx.role);
  const earned6 = o.monthly.reduce((s, m) => s + m.earned, 0);
  const redeemed6 = o.monthly.reduce((s, m) => s + m.redeemed, 0);
  const max = Math.max(1, ...o.monthly.map((m) => Math.max(m.earned, m.redeemed)));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        icon={G.Loyalty}
        title="Loyalty"
        description={p.enabled
          ? <>Customers earn <Hl>{p.pointsPer100} points per ₹100</Hl>, each worth <Hl>₹{p.rupeePerPoint}</Hl>. You owe <Hl tone="brand">{formatInr(rupeesFor(o.outstanding, p))}</Hl> in unredeemed points across {formatCount(o.holders)} customers.</>
          : <>The program is off. Turn it on below and every new order earns points that customers redeem as Shopify discount codes.</>}
      />

      <StatGrid items={[
        { label: 'Customers enrolled', value: formatCount(o.enrolled), hint: `${formatCount(o.holders)} with a balance` },
        { label: 'Points outstanding', value: formatCount(o.outstanding), hint: `${formatInr(rupeesFor(o.outstanding, p))} liability` },
        { label: 'Earned, 6 months', value: formatCount(earned6) },
        { label: 'Redeemed, 6 months', value: formatCount(redeemed6), hint: earned6 ? `${Math.round((redeemed6 / earned6) * 100)}% of earned` : undefined },
      ]} />

      <Grid cols={2}>
        <Card title="Program settings" description={admin ? 'Applies to new orders from now on.' : 'Only admins can change the program.'}>
          <ActionForm action={saveProgram} className="flex flex-col gap-4">
            <label className="flex items-center justify-between gap-3 text-[13.5px] font-medium">
              Earn points on every order
              <Switch name="enabled" defaultChecked={p.enabled} disabled={!admin} label="Program enabled" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Points per ₹100 spent"><Input name="pointsPer100" type="number" min={0} step="0.5" defaultValue={p.pointsPer100} disabled={!admin} /></Field>
              <Field label="₹ value of one point"><Input name="rupeePerPoint" type="number" min={0} step="0.05" defaultValue={p.rupeePerPoint} disabled={!admin} /></Field>
              <Field label="Minimum to redeem (points)"><Input name="minRedeem" type="number" min={0} step={1} defaultValue={p.minRedeem} disabled={!admin} /></Field>
              <Field label="Points expire after (days)" hint="0 means never."><Input name="expiryDays" type="number" min={0} step={1} defaultValue={p.expiryDays} disabled={!admin} /></Field>
            </div>
            <p className="text-[12.5px] text-ink-3">
              Effective reward: {p.pointsPer100 && p.rupeePerPoint ? <b className="num">{(p.pointsPer100 * p.rupeePerPoint).toFixed(1)}% back</b> : 'none'} on net order value. Cancelled and refunded orders have their points reversed.
            </p>
            {admin && <div className="flex gap-2"><SubmitButton>Save program</SubmitButton><ActionButton action={runExpiryNow} size="md" variant="ghost">Process expiry now</ActionButton></div>}
          </ActionForm>
        </Card>

        <Card title="Earned and redeemed by month" description="Points, last 6 months">
          {o.monthly.length === 0 ? <p className="py-10 text-center text-[13px] text-ink-3">No points activity yet.</p> : (
            <ul className="flex flex-col gap-3">
              {o.monthly.map((m) => (
                <li key={m._id} className="grid grid-cols-[52px_1fr] items-center gap-3 text-[12px]">
                  <span className="text-ink-3">{monthName(m._id)}</span>
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2"><div className="h-2 rounded-full bg-brand" style={{ width: `${(m.earned / max) * 100}%` }} /><span className="num text-ink-2">+{formatCount(m.earned)}</span></div>
                    <div className="flex items-center gap-2"><div className="h-2 rounded-full bg-warning" style={{ width: `${(m.redeemed / max) * 100}%` }} /><span className="num text-ink-2">−{formatCount(m.redeemed)}{m.expired ? ` · ${formatCount(m.expired)} expired` : ''}</span></div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </Grid>

      <Grid cols={2}>
        <Card title="Top point holders" pad={false}>
          <DataTable
            rows={o.top}
            rowKey={(t) => t.customerKey}
            href={(t) => (t.customer ? `/app/customers/${t.customer._id}` : undefined)}
            empty="Nobody holds points yet."
            columns={[
              { key: 'n', label: 'Customer', render: (t) => <div><p className="font-medium">{t.customer?.name || 'Unnamed'}</p><p className="text-[12px] text-ink-3">{maskPhone(t.customer?.phone)}</p></div> },
              { key: 'p', label: 'Points', align: 'right', render: (t) => formatCount(t.points) },
              { key: 'r', label: 'Worth', align: 'right', render: (t) => formatInr(rupeesFor(t.points, p)) },
            ]}
          />
        </Card>

        <Card title="Adjust or redeem" description="Find a customer by phone or email. Or open any customer’s page.">
          {editable ? (
            <ActionForm action={pointsByLookup} className="flex flex-col gap-3" resetOnSuccess>
              <Field label="Customer phone or email"><Input name="customer" required placeholder="98765 43210 or name@example.com" /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Action"><Select name="mode" options={[{ value: 'adjust', label: 'Add or remove points' }, { value: 'redeem', label: 'Redeem for a code' }]} /></Field>
                <Field label="Points" hint="Negative removes (adjust only)"><Input name="points" type="number" step={1} required /></Field>
              </div>
              <Field label="Reason (for adjustments)"><Input name="note" maxLength={200} placeholder="e.g. Birthday bonus" /></Field>
              <SubmitButton>Apply</SubmitButton>
            </ActionForm>
          ) : <p className="text-[13px] text-ink-3">Viewers can’t change points.</p>}
        </Card>
      </Grid>

      <Card title="Recent ledger" pad={false}>
        <DataTable
          rows={o.recent}
          rowKey={(e) => String(e._id)}
          href={(e) => (e.customer ? `/app/customers/${e.customer._id}` : undefined)}
          empty="No points have moved yet."
          columns={[
            { key: 'w', label: 'When', render: (e) => <span className="whitespace-nowrap text-ink-2">{new Date(e.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })}</span> },
            { key: 'c', label: 'Customer', render: (e) => e.customer?.name || maskPhone(e.customer?.phone) || 'Unknown' },
            { key: 'k', label: 'Type', render: (e) => <Badge tone={e.points >= 0 ? 'success' : e.kind === 'redeem' ? 'brand' : 'neutral'}>{KIND_LABEL[e.kind]}</Badge> },
            { key: 'd', label: 'Detail', render: (e) => <span className="text-ink-2">{e.kind === 'redeem' ? `${e.code} · ${formatInr(e.rupees ?? 0)}` : e.note ?? e.by?.label ?? ''}</span> },
            { key: 'p', label: 'Points', align: 'right', render: (e) => <span className={e.points >= 0 ? 'text-success-text' : 'text-danger'}>{e.points >= 0 ? '+' : ''}{formatCount(e.points)}</span> },
          ]}
        />
      </Card>

      <Notice tone="brand" title="Telling customers their balance">
        Journeys can mention points once the message step supports a points variable. Until then, use a WhatsApp template with a variable
        for the balance and fill it from this page, or send redemption codes from the customer page. Ask your {BRAND.name} admin to enable a
        <code className="mx-1 rounded bg-surface px-1 font-mono">{'{{points}}'}</code>token in Journeys (Engage) to automate “you have N points” messages.
      </Notice>

      <p className="text-[12.5px] text-ink-3">Points earned on an order are credited when the order is placed. See <Link className="text-brand" href="/app/offers">Offers</Link> for redemption codes created in Shopify.</p>
    </div>
  );
}
