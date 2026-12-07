import Link from 'next/link';
import mongoose from 'mongoose';
import * as G from '@/components/brand/glyphs';
import { requireWorkspace } from '@/lib/auth/guard';
import { getCredentials } from '@/lib/integrations/store';
import { getSettings } from '@/lib/settings';
import { funnelFrom } from '@/lib/campaigns/stats';
import { phoneVariants } from '@/lib/messaging/variables';
import { formatCount, maskPhone } from '@/lib/format';
import MessageLog from '@/models/MessageLog';
import Automation from '@/models/Automation';
import Campaign from '@/models/Campaign';
import Customer from '@/models/Customer';
import { Badge, Button, Card, DataTable, EmptyState, Notice, PageHeader, Pager, StatGrid, type Column } from '@/components/ui/kit';
const inputClass = 'h-9 rounded-lg bg-surface px-3 text-[13px] text-ink shadow-[var(--shadow-sm)] ring-1 ring-line-strong outline-none placeholder:text-ink-4 focus:ring-2 focus:ring-brand';
import { MESSAGE_STATUS, SOURCE_LABEL } from './status';
import { dateTime, pct, timeAgo } from '../journeys/format';

export const metadata = { title: 'Message log' };
export const dynamic = 'force-dynamic';

const PAGE = 50;
const STATUSES = ['sent', 'delivered', 'read', 'replied', 'failed', 'skipped', 'queued'];
const SOURCES = ['automation', 'campaign', 'test', 'manual'];
const RANGES: Record<string, number> = { '1': 1, '7': 7, '30': 30, '90': 90 };

type SP = { status?: string; source?: string; kind?: string; q?: string; page?: string; days?: string; campaign?: string; journey?: string };

interface Row {
  id: string; to: string; template?: string; status: string; error?: string; reply?: string; kind?: string;
  source: string; sourceName?: string; sourceHref?: string; customerId?: string; at: string;
  deliveredAt?: string; readAt?: string;
}

export default async function MessagesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireWorkspace();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const days = RANGES[sp.days ?? '7'] ?? 7;
  const since = new Date(Date.now() - days * 86_400_000);

  const filter: Record<string, unknown> = { workspaceId: ctx.ws, sentAt: { $gte: since } };
  if (sp.status && STATUSES.includes(sp.status)) filter.status = sp.status;
  if (sp.source && SOURCES.includes(sp.source)) filter['source.kind'] = sp.source;
  if (sp.kind === 'transactional' || sp.kind === 'marketing') filter.kind = sp.kind;
  if (sp.campaign && mongoose.Types.ObjectId.isValid(sp.campaign)) { filter['source.kind'] = 'campaign'; filter['source.id'] = new mongoose.Types.ObjectId(sp.campaign); }
  if (sp.journey && mongoose.Types.ObjectId.isValid(sp.journey)) { filter['source.kind'] = 'automation'; filter['source.id'] = new mongoose.Types.ObjectId(sp.journey); }
  const q = sp.q?.trim();
  if (q) {
    const digits = q.replace(/\D/g, '');
    filter.to = digits.length >= 10 ? { $in: phoneVariants(q) } : digits.length >= 3 ? { $regex: `${digits}$` } : '__none__';
  }
  const statsFilter = { ...filter };
  delete statsFilter.status;

  const [zaptick, settings, total, docs, byStatus] = await Promise.all([
    getCredentials(ctx.workspaceId, 'zaptick'),
    getSettings(ctx.workspaceId),
    MessageLog.countDocuments(filter),
    MessageLog.find(filter).sort({ sentAt: -1 }).skip((page - 1) * PAGE).limit(PAGE).lean(),
    MessageLog.aggregate<{ _id: string; n: number }>([{ $match: statsFilter }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const f = funnelFrom(Object.fromEntries(byStatus.map((s) => [s._id, s.n])));
  const attempted = f.sent + f.failed;

  // Names for sources and links to customers, in three small batch reads.
  const autoIds = [...new Set(docs.filter((d) => d.source?.kind === 'automation' || d.source?.kind === 'test').map((d) => String(d.source?.id)).filter((x) => x && x !== 'undefined'))];
  const campIds = [...new Set(docs.filter((d) => d.source?.kind === 'campaign').map((d) => String(d.source?.id)).filter((x) => x && x !== 'undefined'))];
  const keys = [...new Set(docs.map((d) => d.customerKey).filter((k): k is string => !!k))];
  const [autos, camps, custs] = await Promise.all([
    autoIds.length ? Automation.find({ _id: { $in: autoIds.map((x) => new mongoose.Types.ObjectId(x)) }, workspaceId: ctx.ws }).select('name').lean() : [],
    campIds.length ? Campaign.find({ _id: { $in: campIds.map((x) => new mongoose.Types.ObjectId(x)) }, workspaceId: ctx.ws }).select('name').lean() : [],
    keys.length ? Customer.find({ workspaceId: ctx.ws, customerKey: { $in: keys } }).select('_id customerKey').lean() : [],
  ]);
  const autoName = new Map(autos.map((a) => [String(a._id), a.name]));
  const campName = new Map(camps.map((c) => [String(c._id), c.name]));
  const custId = new Map(custs.map((c) => [c.customerKey, String(c._id)]));

  const rows: Row[] = docs.map((d) => {
    const sid = d.source?.id ? String(d.source.id) : '';
    const kindOfSource = d.source?.kind ?? 'manual';
    return {
      id: String(d._id), to: d.to, template: d.template, status: d.status, error: d.error, reply: d.reply, kind: d.kind,
      source: kindOfSource,
      sourceName: kindOfSource === 'campaign' ? campName.get(sid) : autoName.get(sid),
      sourceHref: sid ? (kindOfSource === 'campaign' ? `/app/campaigns/${sid}` : autoName.has(sid) ? `/app/journeys/${sid}` : undefined) : undefined,
      customerId: d.customerKey ? custId.get(d.customerKey) : undefined,
      at: d.sentAt.toISOString(), deliveredAt: d.deliveredAt?.toISOString(), readAt: d.readAt?.toISOString(),
    };
  });

  const cols: Column<Row>[] = [
    {
      key: 'to', label: 'To', render: (r) => (r.customerId
        ? <Link href={`/app/customers/${r.customerId}`} className="num font-medium hover:text-brand">{maskPhone(r.to)}</Link>
        : <span className="num">{maskPhone(r.to)}</span>),
    },
    { key: 'template', label: 'Template', render: (r) => <span className="font-mono text-[12px]">{r.template ?? '—'}</span> },
    {
      key: 'source', label: 'From', render: (r) => (
        <div>
          <p className="text-[12.5px]">{r.sourceHref ? <Link href={r.sourceHref} className="hover:text-brand">{r.sourceName ?? SOURCE_LABEL[r.source]}</Link> : r.sourceName ?? SOURCE_LABEL[r.source] ?? r.source}</p>
          <p className="text-[11.5px] text-ink-3">{SOURCE_LABEL[r.source] ?? r.source}{r.kind && ` · ${r.kind}`}</p>
        </div>
      ),
    },
    {
      key: 'status', label: 'Status', render: (r) => (
        <div className="max-w-[320px]">
          <Badge tone={MESSAGE_STATUS[r.status]?.tone ?? 'neutral'}>{MESSAGE_STATUS[r.status]?.label ?? r.status}</Badge>
          {r.error && <p className="mt-1 text-[12px] leading-snug text-danger">{r.error}</p>}
          {r.reply && <p className="mt-1 text-[12px] text-ink-3">“{r.reply}”</p>}
        </div>
      ),
    },
    {
      key: 'at', label: 'Sent', align: 'right', render: (r) => (
        <div title={[r.deliveredAt && `Delivered ${dateTime(r.deliveredAt, settings.timezone)}`, r.readAt && `Read ${dateTime(r.readAt, settings.timezone)}`].filter(Boolean).join('\n')}>
          <p>{timeAgo(r.at)}</p>
          <p className="text-[11.5px] text-ink-3">{dateTime(r.at, settings.timezone)}</p>
        </div>
      ),
    },
  ];

  const qs = (over: Partial<SP>) => {
    const p = new URLSearchParams();
    const merged = { ...sp, ...over };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, String(v));
    const s = p.toString();
    return `/app/messages${s ? `?${s}` : ''}`;
  };
  const scoped = sp.campaign ? campName.get(sp.campaign) ?? 'this campaign' : sp.journey ? autoName.get(sp.journey) ?? 'this journey' : null;
  const anyFilter = !!(sp.status || sp.source || sp.kind || q || sp.campaign || sp.journey);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        icon={G.Message}
        title="Message log"
        description={<>Every WhatsApp message journeys, campaigns and tests asked Zaptick to send, and what happened to it.{scoped && <> Showing <b>{scoped}</b>.</>}</>}
      />

      {!zaptick?.secrets.apiKey && (
        <Notice tone="warning" icon={G.Integrations} title="Zaptick isn't connected" action={<Button size="sm" variant="primary" href="/app/integrations">Connect Zaptick</Button>}>
          Nothing can be sent until it is.
        </Notice>
      )}
      {!!zaptick?.secrets.apiKey && f.sent >= 5 && f.delivered === 0 && (
        <Notice tone="neutral" title="No delivery updates yet">
          Delivered and read statuses arrive through Zaptick&apos;s webhook. Add the webhook URL from <Link className="font-medium text-brand" href="/app/integrations">Integrations</Link> in Zaptick → Developer → Webhooks.
        </Notice>
      )}

      <StatGrid items={[
        { label: `Sent, last ${days} day${days === 1 ? '' : 's'}`, value: formatCount(f.sent), hint: f.skipped ? `${formatCount(f.skipped)} skipped by cap` : undefined },
        { label: 'Delivery rate', value: pct(f.delivered, f.sent), hint: `${formatCount(f.delivered)} delivered` },
        { label: 'Read rate', value: pct(f.read, f.delivered), hint: `${formatCount(f.read)} read · ${formatCount(f.replied)} replied` },
        { label: 'Failed', value: pct(f.failed, attempted), hint: `${formatCount(f.failed)} messages`, tone: f.failed > 0 && f.failed / Math.max(attempted, 1) > 0.05 ? 'bad' : undefined },
      ]} />

      <Card pad={false}>
        <form method="get" className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
          {sp.campaign && <input type="hidden" name="campaign" value={sp.campaign} />}
          {sp.journey && <input type="hidden" name="journey" value={sp.journey} />}
          <input name="q" defaultValue={q} placeholder="Search phone number" className={`${inputClass} h-8 w-[200px]`} inputMode="tel" />
          <FilterSelect name="status" value={sp.status} options={[['', 'Any status'], ...STATUSES.map((s) => [s, MESSAGE_STATUS[s]!.label] as [string, string])]} />
          {!sp.campaign && !sp.journey && <FilterSelect name="source" value={sp.source} options={[['', 'Any source'], ...SOURCES.map((s) => [s, SOURCE_LABEL[s]!] as [string, string])]} />}
          <FilterSelect name="kind" value={sp.kind} options={[['', 'Any kind'], ['marketing', 'Marketing'], ['transactional', 'Transactional']]} />
          <FilterSelect name="days" value={sp.days ?? '7'} options={[['1', 'Last 24 hours'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']]} />
          <button type="submit" className="h-8 rounded-lg bg-surface px-3 text-[13px] font-medium ring-1 ring-line-strong hover:bg-surface-2">Apply</button>
          {anyFilter && <Link href="/app/messages" className="px-2 text-[12.5px] text-ink-3 hover:text-ink">Clear</Link>}
          <span className="num ml-auto text-[12.5px] text-ink-3">{formatCount(total)} messages</span>
        </form>
        <DataTable
          columns={cols}
          rows={rows}
          rowKey={(r) => r.id}
          empty={anyFilter
            ? <EmptyState compact icon={G.Message} title="No messages match" body="Try a wider date range or clear the filters." action={<Button size="sm" href="/app/messages">Clear filters</Button>} />
            : <EmptyState compact icon={G.Message} title="No messages yet" body="Messages appear here as soon as a journey or campaign sends one." action={<Button size="sm" variant="primary" href="/app/journeys">Set up a journey</Button>} />}
        />
        <Pager page={page} pageSize={PAGE} total={total} hrefFor={(p) => qs({ page: String(p) })} />
      </Card>
    </div>
  );
}

function FilterSelect({ name, value, options }: { name: string; value?: string; options: Array<[string, string]> }) {
  return (
    <select name={name} defaultValue={value ?? ''} className={`${inputClass} h-8 w-auto pr-8`}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}
