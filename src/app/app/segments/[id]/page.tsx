import mongoose from 'mongoose';
import { notFound } from 'next/navigation';
import { Download } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { requireWorkspace, canEdit } from '@/lib/auth/guard';
import { compileSegment, describeRules } from '@/lib/segments/compile';
import { TIERS } from '@/lib/rfm/tiers';
import { daysAgo, formatCount, formatInr, maskPhone } from '@/lib/format';
import Segment, { type SegmentRule } from '@/models/Segment';
import Customer from '@/models/Customer';
import { Badge, Button, Card, DataTable, PageHeader } from '@/components/ui/kit';
import { SegmentBuilder } from '../SegmentBuilder';
import { DeleteSegment } from './DeleteSegment';

export const metadata = { title: 'Segment' };
export const dynamic = 'force-dynamic';

const TIER_LABELS = Object.fromEntries(Object.values(TIERS).map((t) => [t.id, t.label]));

export default async function SegmentPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireWorkspace();
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) notFound();
  const seg = await Segment.findOne({ _id: id, workspaceId: ctx.ws }).lean();
  if (!seg) notFound();
  const filter = compileSegment(ctx.workspaceId, seg.match, seg.rules);
  const [count, sample] = await Promise.all([
    Customer.countDocuments(filter),
    Customer.find(filter).sort({ 'stats.totalSpent': -1 }).limit(25).select('name phone email stats rfm').lean(),
  ]);
  if (count !== seg.cachedCount) await Segment.updateOne({ _id: seg._id }, { $set: { cachedCount: count, cachedAt: new Date() } });
  const editable = canEdit(ctx.role);
  const now = Date.now();
  const rules: SegmentRule[] = seg.rules.map((r) => ({ field: r.field, op: r.op, value: r.value }));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        icon={G.Segments}
        eyebrow="Segments"
        title={seg.name}
        description={<>{describeRules(rules, seg.match, TIER_LABELS)} · <b className="num">{formatCount(count)}</b> customers right now.</>}
        actions={<>
          <a href={`/app/segments/${id}/export`} download className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-surface px-3 text-[13px] font-medium shadow-[var(--shadow-sm)] ring-1 ring-line-strong hover:bg-surface-2"><Download className="size-3.5" />Export CSV</a>
          <Button variant="primary" icon={G.Campaign} href={`/app/campaigns/new?segment=${id}`}>Send campaign</Button>
        </>}
      />

      <SegmentBuilder id={id} initial={{ name: seg.name, match: seg.match, rules }} canEdit={editable} />

      <Card title="Top customers in this segment" description="By lifetime spend. Export for the full list." pad={false}>
        <DataTable
          rows={sample}
          rowKey={(c) => String(c._id)}
          href={(c) => `/app/customers/${c._id}`}
          empty="Nobody matches these rules right now."
          columns={[
            { key: 'n', label: 'Customer', render: (c) => <div><p className="font-medium">{c.name || 'Unnamed'}</p><p className="text-[12px] text-ink-3">{maskPhone(c.phone) || c.email || '—'}</p></div> },
            { key: 't', label: 'Group', render: (c) => c.rfm?.tier ? <Badge>{TIERS[c.rfm.tier].label}</Badge> : '–' },
            { key: 'o', label: 'Orders', align: 'right', render: (c) => formatCount(c.stats?.ordersCount ?? 0) },
            { key: 's', label: 'Spent', align: 'right', render: (c) => formatInr(c.stats?.totalSpent ?? 0) },
            { key: 'l', label: 'Last order', align: 'right', render: (c) => c.stats?.lastOrderAt ? daysAgo(Math.floor((now - new Date(c.stats.lastOrderAt).getTime()) / 86_400_000)) : '–' },
          ]}
        />
      </Card>

      {editable && (
        <div><DeleteSegment id={id} name={seg.name} /></div>
      )}
    </div>
  );
}
