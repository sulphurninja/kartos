import Link from 'next/link';
import { notFound } from 'next/navigation';
import mongoose from 'mongoose';
import { ArrowLeft, Pause, Play, X } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { canEdit, requireWorkspace } from '@/lib/auth/guard';
import { getSettings } from '@/lib/settings';
import { campaignDelivery } from '@/lib/campaigns/stats';
import { formatCount, formatInr, maskPhone } from '@/lib/format';
import Campaign from '@/models/Campaign';
import MessageLog from '@/models/MessageLog';
import Customer from '@/models/Customer';
import { Badge, Button, Card, DataTable, Grid, Notice, PageHeader, Progress, StatGrid, type Column } from '@/components/ui/kit';
import { DropFunnel } from '@/components/ui/story';
import { ActionButton } from '@/components/ui/forms';
import { cancelCampaign, pauseCampaign, resumeCampaign } from '../actions';
import { CAMPAIGN_STATUS } from '../status';
import { MESSAGE_STATUS } from '../../messages/status';
import { dateTime, pct, timeAgo } from '../../journeys/format';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Campaign' };

interface LogRow { id: string; to: string; status: string; error?: string; at: string; customerId?: string; reply?: string }

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireWorkspace();
  if (!mongoose.Types.ObjectId.isValid(id)) notFound();
  const c = await Campaign.findOne({ _id: new mongoose.Types.ObjectId(id), workspaceId: ctx.ws }).lean();
  if (!c) notFound();
  const editable = canEdit(ctx.role);

  const [settings, delivery, logs, errors] = await Promise.all([
    getSettings(ctx.workspaceId),
    campaignDelivery(ctx.ws, [c._id]),
    MessageLog.find({ workspaceId: ctx.ws, 'source.kind': 'campaign', 'source.id': c._id }).sort({ sentAt: -1 }).limit(25).lean(),
    MessageLog.aggregate<{ _id: string; n: number }>([
      { $match: { workspaceId: ctx.ws, 'source.kind': 'campaign', 'source.id': c._id, status: { $in: ['failed', 'skipped'] } } },
      { $group: { _id: { $ifNull: ['$error', 'Unknown error'] }, n: { $sum: 1 } } },
      { $sort: { n: -1 } }, { $limit: 5 },
    ]),
  ]);
  const d = delivery.get(String(c._id))!;
  const keys = [...new Set(logs.map((l) => l.customerKey).filter((k): k is string => !!k))];
  const custs = keys.length ? await Customer.find({ workspaceId: ctx.ws, customerKey: { $in: keys } }).select('_id customerKey').lean() : [];
  const custId = new Map(custs.map((x) => [x.customerKey, String(x._id)]));

  const counts = c.counts ?? { audience: 0, sent: 0, failed: 0, skipped: 0, converted: 0, revenue: 0 };
  const handled = (counts.sent ?? 0) + (counts.failed ?? 0) + (counts.skipped ?? 0);
  const st = CAMPAIGN_STATUS[c.status] ?? { label: c.status, tone: 'neutral' as const };
  const active = c.status === 'scheduled' || c.status === 'sending';

  const rows: LogRow[] = logs.map((l) => ({
    id: String(l._id), to: l.to, status: l.status, error: l.error, at: l.sentAt.toISOString(),
    customerId: l.customerKey ? custId.get(l.customerKey) : undefined, reply: l.reply,
  }));
  const cols: Column<LogRow>[] = [
    { key: 'to', label: 'To', render: (r) => (r.customerId ? <Link href={`/app/customers/${r.customerId}`} className="num font-medium hover:text-brand">{maskPhone(r.to)}</Link> : <span className="num">{maskPhone(r.to)}</span>) },
    { key: 'status', label: 'Status', render: (r) => <Badge tone={MESSAGE_STATUS[r.status]?.tone ?? 'neutral'}>{MESSAGE_STATUS[r.status]?.label ?? r.status}</Badge> },
    { key: 'detail', label: 'Detail', render: (r) => <span className="text-[12.5px] text-ink-3">{r.error ?? (r.reply ? `Replied: “${r.reply}”` : '')}</span> },
    { key: 'at', label: 'Sent', align: 'right', render: (r) => <span title={dateTime(r.at, settings.timezone)}>{timeAgo(r.at)}</span> },
  ];

  return (
    <div className="flex flex-col gap-6">
      <Link href="/app/campaigns" className="inline-flex w-fit items-center gap-1.5 text-[12.5px] text-ink-3 hover:text-ink"><ArrowLeft className="size-3.5" />Campaigns</Link>
      <PageHeader
        icon={G.Campaign}
        title={c.name}
        eyebrow={<Badge tone={st.tone} dot>{st.label}</Badge>}
        description={<>
          <span className="font-mono">{c.template}</span> to {c.audience?.label ?? 'customers'} ({formatCount(counts.audience ?? 0)}).{' '}
          {c.status === 'scheduled' && (c.scheduledAt && c.scheduledAt.getTime() > Date.now() ? <>Sends {dateTime(c.scheduledAt, settings.timezone)}.</> : <>Starting within a minute.</>)}
          {c.status === 'sending' && c.scheduledAt && c.scheduledAt.getTime() > Date.now() + 60_000 && <>Waiting for quiet hours to end, resumes {dateTime(c.scheduledAt, settings.timezone)}.</>}
          {c.finishedAt && <>Finished {dateTime(c.finishedAt, settings.timezone)}.</>}
        </>}
        actions={editable && (
          <>
            {active && <ActionButton action={pauseCampaign.bind(null, id)} size="md"><Pause className="size-3.5" />Pause</ActionButton>}
            {c.status === 'paused' && <ActionButton action={resumeCampaign.bind(null, id)} size="md" variant="primary"><Play className="size-3.5" />Resume</ActionButton>}
            {(active || c.status === 'paused') && (
              <ActionButton action={cancelCampaign.bind(null, id)} size="md" variant="danger" confirm="Cancel this campaign? No more messages will be sent. This can't be undone."><X className="size-3.5" />Cancel</ActionButton>
            )}
          </>
        )}
      />

      {c.lastError && (c.status === 'paused' || c.status === 'failed') && (
        <Notice tone={c.status === 'failed' ? 'danger' : 'warning'} title={c.status === 'failed' ? 'Campaign failed' : 'Campaign paused'}
          action={c.lastError.includes('Zaptick') ? <Button size="sm" href="/app/integrations">Integrations</Button> : undefined}>
          {c.lastError}
        </Notice>
      )}

      <Card title="Progress" description={`${formatCount(handled)} of ${formatCount(counts.audience ?? 0)} customers processed`}>
        <Progress value={counts.audience ? (handled / counts.audience) * 100 : 0} tone={c.status === 'sent' ? 'success' : 'brand'} />
        <p className="mt-2 text-[12.5px] text-ink-3">
          {formatCount(counts.sent ?? 0)} sent · {formatCount(counts.failed ?? 0)} failed · {formatCount(counts.skipped ?? 0)} skipped (weekly cap or no number)
        </p>
      </Card>

      <StatGrid items={[
        { label: 'Delivered', value: pct(d.delivered, counts.sent ?? 0), hint: `${formatCount(d.delivered)} messages` },
        { label: 'Read', value: pct(d.read, counts.sent ?? 0), hint: `${formatCount(d.read)} messages` },
        { label: 'Orders within 7 days', value: formatCount(counts.converted ?? 0), hint: pct(counts.converted ?? 0, counts.sent ?? 0) + ' of sent' },
        { label: 'Revenue', value: formatInr(counts.revenue ?? 0), tone: (counts.revenue ?? 0) > 0 ? 'good' : undefined },
      ]} />

      <Grid cols={2}>
        <Card title="Funnel" description="Delivery and reads come from Zaptick's status webhook.">
          {(counts.sent ?? 0) > 0
            ? <DropFunnel steps={[
                { label: 'Audience', value: counts.audience ?? 0 },
                { label: 'Sent', value: counts.sent ?? 0, lostBecause: 'cap, no number or failed' },
                { label: 'Delivered', value: d.delivered, lostBecause: 'phone off or not on WhatsApp' },
                { label: 'Read', value: d.read },
                { label: 'Ordered', value: counts.converted ?? 0 },
              ]} />
            : <p className="py-8 text-center text-[13px] text-ink-3">Nothing sent yet.</p>}
        </Card>
        <Card title="Why messages didn't go" description="Top failure and skip reasons.">
          {errors.length
            ? <ul className="flex flex-col gap-2 text-[13px]">{errors.map((e) => <li key={e._id} className="flex justify-between gap-3"><span className="text-ink-2">{e._id}</span><span className="num font-medium">{formatCount(e.n)}</span></li>)}</ul>
            : <p className="py-8 text-center text-[13px] text-ink-3">No failures.</p>}
        </Card>
      </Grid>

      <Card pad={false} title="Latest messages" action={<Button size="sm" variant="ghost" href={`/app/messages?campaign=${id}`}>Open in message log</Button>}>
        <DataTable columns={cols} rows={rows} rowKey={(r) => r.id} empty="No messages yet." />
      </Card>
    </div>
  );
}
