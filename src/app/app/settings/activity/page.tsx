import Link from 'next/link';
import { requireWorkspace } from '@/lib/auth/guard';
import AuditLog from '@/models/AuditLog';
import { Badge, Card, DataTable, Pager } from '@/components/ui/kit';
import { SettingsHeader } from '@/components/settings/SettingsTabs';

export const metadata = { title: 'Activity · Settings' };
export const dynamic = 'force-dynamic';

const PAGE = 50;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ACTOR = { user: 'Person', agent: 'Agent', system: 'System' } as const;

type SP = { area?: string; actor?: string; q?: string; page?: string };

export default async function ActivityPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireWorkspace();
  const sp = await searchParams;
  const page = Math.max(1, Math.min(1000, Number(sp.page) || 1));
  const areas = (await AuditLog.aggregate<{ _id: string }>([
    { $match: { workspaceId: ctx.ws } },
    { $group: { _id: { $arrayElemAt: [{ $split: ['$action', '.'] }, 0] } } },
    { $sort: { _id: 1 } },
    { $limit: 50 },
  ])).map((a) => a._id).filter(Boolean);

  const filter: Record<string, unknown> = { workspaceId: ctx.ws };
  if (sp.area && areas.includes(sp.area)) filter.action = { $regex: `^${escape(sp.area)}\\.` };
  if (sp.actor && sp.actor in ACTOR) filter['actor.kind'] = sp.actor;
  const q = (sp.q ?? '').trim().slice(0, 80);
  if (q) filter.$or = [{ target: { $regex: escape(q), $options: 'i' } }, { detail: { $regex: escape(q), $options: 'i' } }, { 'actor.label': { $regex: escape(q), $options: 'i' } }];

  const [rows, total] = await Promise.all([
    AuditLog.find(filter).sort({ at: -1 }).skip((page - 1) * PAGE).limit(PAGE).lean(),
    AuditLog.countDocuments(filter),
  ]);
  const href = (p: number) => {
    const u = new URLSearchParams(Object.entries({ ...sp, page: String(p) }).filter(([, v]) => v) as Array<[string, string]>);
    return `/app/settings/activity?${u}`;
  };

  return (
    <div className="flex flex-col gap-6">
      <SettingsHeader active="activity" description="Every change made in this workspace, by people, the agent and the system. Kept for 400 days." />
      <Card pad={false}>
        <form method="get" className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3 text-[13px]">
          <select name="area" defaultValue={sp.area ?? ''} aria-label="Area" className="h-8 rounded-lg bg-surface px-2 ring-1 ring-line-strong">
            <option value="">All areas</option>
            {areas.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <select name="actor" defaultValue={sp.actor ?? ''} aria-label="Who" className="h-8 rounded-lg bg-surface px-2 ring-1 ring-line-strong">
            <option value="">Anyone</option>
            {Object.entries(ACTOR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input name="q" defaultValue={q} placeholder="Search target, detail or person" className="h-8 min-w-[220px] flex-1 rounded-lg bg-surface px-2.5 ring-1 ring-line-strong outline-none focus:ring-2 focus:ring-brand" />
          <button className="h-8 rounded-lg bg-surface px-3 font-medium ring-1 ring-line-strong hover:bg-surface-2">Filter</button>
          {(sp.area || sp.actor || q) && <Link href="/app/settings/activity" className="px-2 text-ink-3 hover:text-ink">Clear</Link>}
        </form>
        <DataTable
          rows={rows}
          rowKey={(r) => String(r._id)}
          empty="No activity matches."
          columns={[
            { key: 'w', label: 'When', width: '170px', render: (r) => <span className="whitespace-nowrap text-ink-2">{new Date(r.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })}</span> },
            { key: 'a', label: 'Who', render: (r) => <span className="flex items-center gap-2"><Badge tone={r.actor?.kind === 'agent' ? 'brand' : r.actor?.kind === 'system' ? 'info' : 'neutral'}>{ACTOR[r.actor?.kind ?? 'system']}</Badge><span className="text-ink-2">{r.actor?.label}</span></span> },
            { key: 'x', label: 'What', render: (r) => <span className="font-mono text-[12px]">{r.action}</span> },
            { key: 't', label: 'Target', render: (r) => <div className="max-w-[420px]"><p className="truncate">{r.target ?? '—'}</p>{r.detail && <p className="truncate text-[12px] text-ink-3">{r.detail}</p>}</div> },
          ]}
        />
        <Pager page={page} pageSize={PAGE} total={total} hrefFor={href} />
      </Card>
    </div>
  );
}
