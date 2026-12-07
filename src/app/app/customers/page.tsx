import Link from 'next/link';
import { Download, Search } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { requireWorkspace, canEdit } from '@/lib/auth/guard';
import { getCustomerSummary } from '@/lib/rfm/summary';
import { TIERS, TIER_ORDER, type Tier } from '@/lib/rfm/tiers';
import { daysAgo, formatCount, formatInr, maskPhone } from '@/lib/format';
import Customer from '@/models/Customer';
import { Badge, Button, Card, DataTable, EmptyState, PageHeader, Pager, cx } from '@/components/ui/kit';
import { Hl } from '@/components/ui/story';
import { SORTS, customerFilter, sortFor, type CustomerQuery } from './query';

export const metadata = { title: 'Customers' };
export const dynamic = 'force-dynamic';

const PAGE = 50;

export default async function CustomersPage({ searchParams }: { searchParams: Promise<CustomerQuery> }) {
  const ctx = await requireWorkspace();
  const q = await searchParams;
  const page = Math.max(1, Math.min(2000, Number(q.page) || 1));
  const tier = (TIER_ORDER as string[]).includes(q.tier ?? '') ? (q.tier as Tier) : undefined;
  const sortKey = q.sort && q.sort in SORTS ? q.sort : 'spent';
  const filter = customerFilter(ctx.ws, q);

  const [summary, total, rows] = await Promise.all([
    getCustomerSummary(ctx.workspaceId),
    Customer.countDocuments(filter),
    Customer.find(filter).sort(sortFor(q.sort).sort).skip((page - 1) * PAGE).limit(PAGE).select('name phone email stats rfm').lean(),
  ]);
  const showContact = canEdit(ctx.role);
  const href = (patch: Partial<CustomerQuery>) => {
    const p = new URLSearchParams(Object.entries({ q: q.q, tier: q.tier, sort: q.sort, ...patch }).filter(([, v]) => v) as Array<[string, string]>);
    const s = p.toString();
    return `/app/customers${s ? `?${s}` : ''}`;
  };
  const exportQs = new URLSearchParams(Object.entries({ q: q.q, tier: q.tier, sort: q.sort }).filter(([, v]) => v) as Array<[string, string]>).toString();
  const now = Date.now();
  const champs = summary.tiers.find((t) => t.tier === 'champion');

  if (summary.totalCustomers === 0 && !total) {
    return (
      <div>
        <PageHeader icon={G.Customers} title="Customers" description="Everyone who has bought from you, sorted into groups by how recently, how often and how much they buy." />
        <Card><EmptyState icon={G.Customers} title="No customers yet" body="Customers appear once your Shopify orders are imported." action={<Button variant="primary" href="/app/settings">Connect Shopify</Button>} /></Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        icon={G.Customers}
        title="Customers"
        description={<>{formatCount(summary.totalCustomers)} people have bought from you{champs?.customers ? <>. Your <b>{formatCount(champs.customers)} Champions</b> bring in <Hl tone="good">{Math.round(champs.revenueShare)}% of revenue</Hl></> : ''}.</>}
        actions={<>
          <a href={`/app/customers/export${exportQs ? `?${exportQs}` : ''}`} download className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-surface px-3 text-[13px] font-medium shadow-[var(--shadow-sm)] ring-1 ring-line-strong hover:bg-surface-2"><Download className="size-3.5" />Export CSV{showContact ? '' : ' (masked)'}</a>
          <Button href="/app/segments/new">Build a segment</Button>
        </>}
      />

      <div className="rise rise-1 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-9">
        {summary.tiers.map((t) => {
          const on = tier === t.tier;
          return (
            <Link key={t.tier} href={href({ tier: on ? undefined : t.tier, page: undefined })} title={`${TIERS[t.tier].who} ${TIERS[t.tier].play}`}
              className={cx('rounded-xl bg-surface p-3 shadow-card ring-1 transition-shadow hover:ring-line-strong', on ? 'ring-2 ring-brand' : 'ring-line')}>
              <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2"><span className="size-2 rounded-full" style={{ background: TIERS[t.tier].color }} />{TIERS[t.tier].label}</span>
              <span className="num mt-1.5 block text-[18px] font-semibold">{formatCount(t.customers)}</span>
              <span className="num block text-[11.5px] text-ink-3">{Math.round(t.revenueShare)}% of revenue</span>
            </Link>
          );
        })}
      </div>

      {tier && (
        <p className="rise rounded-xl bg-brand-subtle px-4 py-3 text-[13px] text-brand">
          <b>{TIERS[tier].label}:</b> {TIERS[tier].who} {TIERS[tier].play}
        </p>
      )}

      <Card pad={false}>
        <form method="get" action="/app/customers" className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
          {tier && <input type="hidden" name="tier" value={tier} />}
          <div className="flex h-8 min-w-[260px] flex-1 items-center gap-2 rounded-lg bg-surface px-2.5 ring-1 ring-line-strong focus-within:ring-2 focus-within:ring-brand">
            <Search className="size-3.5 text-ink-3" />
            <input name="q" defaultValue={q.q} placeholder="Search name, phone or email" className="h-full flex-1 bg-transparent text-[13px] outline-none placeholder:text-ink-4" />
          </div>
          <select name="sort" defaultValue={sortKey} aria-label="Sort" className="h-8 rounded-lg bg-surface px-2 text-[13px] ring-1 ring-line-strong">
            {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>Sort: {v.label}</option>)}
          </select>
          <button className="h-8 rounded-lg bg-surface px-3 text-[13px] font-medium ring-1 ring-line-strong hover:bg-surface-2">Apply</button>
          {(q.q || tier) && <Link href="/app/customers" className="px-2 text-[12.5px] text-ink-3 hover:text-ink">Clear</Link>}
          <span className="num ml-auto text-[12.5px] text-ink-3">{formatCount(total)} match</span>
        </form>
        <DataTable
          rows={rows}
          rowKey={(c) => String(c._id)}
          href={(c) => `/app/customers/${c._id}`}
          empty="No customers match. Try a different search or group."
          columns={[
            { key: 'n', label: 'Customer', render: (c) => <div><p className="font-medium">{c.name || 'Unnamed'}</p><p className="text-[12px] text-ink-3">{(showContact ? c.phone : maskPhone(c.phone)) || c.email || '—'}</p></div> },
            { key: 't', label: 'Group', render: (c) => c.rfm?.tier ? <Badge><span className="size-1.5 rounded-full" style={{ background: TIERS[c.rfm.tier].color }} />{TIERS[c.rfm.tier].label}</Badge> : <span className="text-ink-3">Not scored</span> },
            { key: 'o', label: 'Orders', align: 'right', render: (c) => formatCount(c.stats?.ordersCount ?? 0) },
            { key: 's', label: 'Spent', align: 'right', render: (c) => formatInr(c.stats?.totalSpent ?? 0) },
            { key: 'c', label: 'COD / RTO', align: 'right', render: (c) => <span className={cx((c.stats?.rtoOrders ?? 0) > 0 && 'text-danger')}>{c.stats?.codOrders ?? 0} / {c.stats?.rtoOrders ?? 0}</span> },
            { key: 'l', label: 'Last order', align: 'right', render: (c) => c.stats?.lastOrderAt ? daysAgo(Math.floor((now - new Date(c.stats.lastOrderAt).getTime()) / 86_400_000)) : '–' },
          ]}
        />
        <Pager page={page} pageSize={PAGE} total={total} hrefFor={(p) => href({ page: String(p) })} />
      </Card>
    </div>
  );
}
