import { Plus } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { canEdit, requireWorkspace } from '@/lib/auth/guard';
import { getCredentials } from '@/lib/integrations/store';
import { campaignDelivery, type DeliveryStats } from '@/lib/campaigns/stats';
import { getSettings } from '@/lib/settings';
import { formatCount, formatInr } from '@/lib/format';
import Campaign from '@/models/Campaign';
import { Badge, Button, Card, DataTable, EmptyState, Notice, PageHeader, Pager, Progress, type Column } from '@/components/ui/kit';
import { CAMPAIGN_STATUS } from './status';
import { Hl, KeyNumbers } from '@/components/ui/story';
import { dateTime, pct, timeAgo } from '../journeys/format';

export const metadata = { title: 'Campaigns' };
export const dynamic = 'force-dynamic';

const PAGE = 25;

interface Row {
  id: string; name: string; template: string; status: string; audience: string; size: number;
  sent: number; d: DeliveryStats; revenue: number; converted: number; when?: string; error?: string;
}

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const ctx = await requireWorkspace();
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const [zaptick, settings, total, docs, totals] = await Promise.all([
    getCredentials(ctx.workspaceId, 'zaptick'),
    getSettings(ctx.workspaceId),
    Campaign.countDocuments({ workspaceId: ctx.ws }),
    Campaign.find({ workspaceId: ctx.ws }).sort({ createdAt: -1 }).skip((page - 1) * PAGE).limit(PAGE).lean(),
    Campaign.aggregate<{ sent: number; revenue: number; converted: number }>([
      { $match: { workspaceId: ctx.ws } },
      { $group: { _id: null, sent: { $sum: '$counts.sent' }, revenue: { $sum: '$counts.revenue' }, converted: { $sum: '$counts.converted' } } },
    ]),
  ]);
  const connected = !!zaptick?.secrets.apiKey;
  const delivery = await campaignDelivery(ctx.ws, docs.map((d) => d._id));
  const t = totals[0] ?? { sent: 0, revenue: 0, converted: 0 };

  const rows: Row[] = docs.map((c) => ({
    id: String(c._id), name: c.name, template: c.template, status: c.status,
    audience: c.audience?.label ?? (c.audience?.kind === 'all' ? 'All customers with a phone' : 'Segment'),
    size: c.counts?.audience ?? 0, sent: c.counts?.sent ?? 0, d: delivery.get(String(c._id))!,
    revenue: c.counts?.revenue ?? 0, converted: c.counts?.converted ?? 0,
    when: (c.status === 'scheduled' ? c.scheduledAt : c.startedAt ?? c.scheduledAt ?? c.createdAt)?.toISOString(),
    error: c.lastError,
  }));

  const cols: Column<Row>[] = [
    {
      key: 'name', label: 'Campaign', render: (r) => (
        <div className="min-w-0">
          <p className="font-medium">{r.name}</p>
          <p className="text-[12px] text-ink-3"><span className="font-mono">{r.template}</span> · {r.status === 'scheduled' ? `sends ${dateTime(r.when, settings.timezone)}` : timeAgo(r.when)}</p>
        </div>
      ),
    },
    {
      key: 'status', label: 'Status', render: (r) => (
        <div className="flex w-[130px] flex-col gap-1.5">
          <Badge tone={CAMPAIGN_STATUS[r.status]?.tone ?? 'neutral'} dot className="w-fit">{CAMPAIGN_STATUS[r.status]?.label ?? r.status}</Badge>
          {(r.status === 'sending' || r.status === 'paused') && r.size > 0 && <Progress value={((r.sent + r.d.failed + r.d.skipped) / r.size) * 100} />}
          {r.error && r.status === 'paused' && <span className="text-[11.5px] text-warning-text">{r.error}</span>}
        </div>
      ),
    },
    { key: 'audience', label: 'Audience', render: (r) => <div><p className="max-w-[200px] truncate">{r.audience}</p><p className="num text-[12px] text-ink-3">{formatCount(r.size)} customers</p></div> },
    { key: 'sent', label: 'Sent', align: 'right', render: (r) => formatCount(r.sent) },
    { key: 'delivered', label: 'Delivered', align: 'right', render: (r) => <span>{formatCount(r.d.delivered)}<span className="ml-1.5 text-ink-3">{pct(r.d.delivered, r.sent)}</span></span> },
    { key: 'read', label: 'Read', align: 'right', render: (r) => <span>{formatCount(r.d.read)}<span className="ml-1.5 text-ink-3">{pct(r.d.read, r.sent)}</span></span> },
    { key: 'failed', label: 'Failed', align: 'right', render: (r) => (r.d.failed ? <span className="text-danger">{formatCount(r.d.failed)}</span> : <span className="text-ink-4">0</span>) },
    { key: 'revenue', label: 'Revenue', align: 'right', render: (r) => <div><p className="font-semibold">{formatInr(r.revenue)}</p>{r.converted > 0 && <p className="text-[12px] text-ink-3">{formatCount(r.converted)} orders</p>}</div> },
  ];

  return (
    <div className="flex flex-col gap-7">
      <PageHeader
        icon={G.Campaign}
        title="Campaigns"
        description={total
          ? <>One-off WhatsApp broadcasts. <Hl>{formatCount(t.sent)}</Hl> messages sent so far, credited with <Hl tone={t.revenue ? 'good' : 'neutral'}>{formatInr(t.revenue)}</Hl> in orders placed within 7 days of a message.</>
          : <>One-off WhatsApp broadcasts to a segment: a launch, a sale, a restock. Orders within 7 days of a message are credited to the campaign.</>}
        actions={canEdit(ctx.role) && connected ? <Button variant="primary" href="/app/campaigns/new" icon={Plus}>New campaign</Button> : undefined}
      />

      {!connected && (
        <Notice tone="warning" icon={G.Integrations} title="Zaptick isn't connected" action={<Button size="sm" variant="primary" href="/app/integrations">Connect Zaptick</Button>}>
          Campaigns are sent as approved WhatsApp templates through Zaptick.
        </Notice>
      )}

      {total > 0 && t.sent > 0 && (
        <KeyNumbers items={[
          { value: formatCount(t.sent), label: 'campaign messages accepted by WhatsApp' },
          { value: formatCount(t.converted), label: 'orders placed within 7 days of a campaign message', tone: t.converted ? 'good' : 'neutral' },
          { value: formatInr(t.revenue), label: 'in attributed revenue', tone: t.revenue ? 'good' : 'neutral', note: 'Last campaign message before the order gets the credit' },
        ]} />
      )}

      <Card pad={false}>
        <DataTable
          columns={cols}
          rows={rows}
          rowKey={(r) => r.id}
          href={(r) => `/app/campaigns/${r.id}`}
          empty={
            <EmptyState
              icon={G.Campaign}
              title="No campaigns yet"
              body="Pick a segment, choose an approved template and send. Quiet hours and the weekly cap keep it respectful."
              action={connected && canEdit(ctx.role) ? <Button variant="primary" href="/app/campaigns/new" icon={Plus}>New campaign</Button> : <Button href="/app/integrations">Connect Zaptick</Button>}
            />
          }
        />
        <Pager page={page} pageSize={PAGE} total={total} hrefFor={(p) => `/app/campaigns?page=${p}`} />
      </Card>
    </div>
  );
}
