import { Plus, RefreshCw } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { requireWorkspace, canEdit } from '@/lib/auth/guard';
import { describeRules } from '@/lib/segments/compile';
import { TIERS } from '@/lib/rfm/tiers';
import { formatCount } from '@/lib/format';
import Segment from '@/models/Segment';
import Customer from '@/models/Customer';
import { Badge, Button, Card, DataTable, EmptyState, PageHeader } from '@/components/ui/kit';
import { ActionButton } from '@/components/ui/forms';
import { Hl } from '@/components/ui/story';
import { refreshCounts, saveTemplate } from './actions';
import { SEGMENT_TEMPLATES } from './templates';

export const metadata = { title: 'Segments' };
export const dynamic = 'force-dynamic';

const TIER_LABELS = Object.fromEntries(Object.values(TIERS).map((t) => [t.id, t.label]));
const ago = (d?: Date) => {
  if (!d) return 'never';
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

export default async function SegmentsPage() {
  const ctx = await requireWorkspace();
  const editable = canEdit(ctx.role);
  const [segments, customers] = await Promise.all([
    Segment.find({ workspaceId: ctx.ws }).sort({ updatedAt: -1 }).limit(200).lean(),
    Customer.countDocuments({ workspaceId: ctx.ws, 'stats.ordersCount': { $gte: 1 } }),
  ]);
  const saved = new Set(segments.map((s) => s.name));
  const templates = SEGMENT_TEMPLATES.filter((t) => !saved.has(t.name));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        icon={G.Segments}
        title="Segments"
        description={<>Saved audiences for campaigns, journeys and ads. You have <Hl>{segments.length} segment{segments.length === 1 ? '' : 's'}</Hl> over <Hl>{formatCount(customers)} customers</Hl>.</>}
        actions={<>
          {editable && segments.length > 0 && <ActionButton action={refreshCounts} size="md"><RefreshCw className="size-3.5" />Refresh counts</ActionButton>}
          {editable && <Button variant="primary" icon={Plus} href="/app/segments/new">New segment</Button>}
        </>}
      />

      {templates.length > 0 && editable && (
        <section className="rise rise-1">
          <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">Starter segments</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {templates.map((t) => (
              <div key={t.key} className="flex flex-col rounded-xl bg-surface p-4 shadow-card ring-1 ring-line">
                <p className="text-[13.5px] font-semibold">{t.name}</p>
                <p className="mt-1 flex-1 text-[12.5px] leading-snug text-ink-3">{t.blurb}</p>
                <div className="mt-3"><ActionButton action={saveTemplate.bind(null, t.key)}>Save</ActionButton></div>
              </div>
            ))}
          </div>
        </section>
      )}

      <Card pad={false} title="Your segments">
        <DataTable
          rows={segments}
          rowKey={(s) => String(s._id)}
          href={(s) => `/app/segments/${s._id}`}
          empty={<EmptyState icon={G.Segments} title="No segments yet" body={customers ? 'Save a starter segment above, or build your own from order history, spend and tiers.' : 'Segments work on customers who have ordered. Connect your store to import them.'} action={editable ? <Button variant="primary" href={customers ? '/app/segments/new' : '/app/settings'}>{customers ? 'New segment' : 'Connect Shopify'}</Button> : undefined} />}
          columns={[
            { key: 'n', label: 'Segment', render: (s) => <div><p className="font-medium">{s.name}</p><p className="mt-0.5 line-clamp-1 text-[12px] text-ink-3">{describeRules(s.rules, s.match, TIER_LABELS)}</p></div> },
            { key: 'm', label: 'Match', render: (s) => <Badge>{s.match === 'any' ? 'Any rule' : 'All rules'}</Badge> },
            { key: 'c', label: 'Customers', align: 'right', render: (s) => s.cachedCount != null ? formatCount(s.cachedCount) : '–' },
            { key: 'a', label: 'Counted', align: 'right', render: (s) => <span className="text-ink-3">{ago(s.cachedAt)}</span> },
            { key: 'x', label: '', align: 'right', render: (s) => <span className="relative z-10"><Button size="sm" href={`/app/campaigns/new?segment=${s._id}`}>Send campaign</Button></span> },
          ]}
        />
      </Card>
    </div>
  );
}
