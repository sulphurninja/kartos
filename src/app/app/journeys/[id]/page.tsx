import Link from 'next/link';
import { notFound } from 'next/navigation';
import mongoose from 'mongoose';
import { ArrowLeft, Trash2 } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { canEdit, requireWorkspace } from '@/lib/auth/guard';
import { getSettings } from '@/lib/settings';
import { PRESET_BY_KEY, TRIGGER_INFO, describeTrigger, type PresetKey } from '@/lib/automation/catalog';
import { activationErrors, holdoutLift } from '@/lib/automation/logic';
import { loadTemplates } from '@/lib/automation/templates';
import { buildContext, sampleSubject } from '@/lib/automation/engine';
import { TIERS, TIER_ORDER, type Tier } from '@/lib/rfm/tiers';
import { formatCount, formatInr, maskPhone } from '@/lib/format';
import type { MessageContext } from '@/lib/messaging/variables';
import Automation, { type StepStat } from '@/models/Automation';
import AutomationRun from '@/models/AutomationRun';
import Customer from '@/models/Customer';
import { Badge, Card, DataTable, Notice, PageHeader, StatGrid, type Column, type Tone } from '@/components/ui/kit';
import { ActionButton, AutoSwitch } from '@/components/ui/forms';
import { deleteJourney, setJourneyActive } from '../actions';
import { timeAgo, dateTime, pct } from '../format';
import { Builder } from './Builder';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) return { title: 'Journey' };
  const a = await Automation.findById(id).select('name').lean();
  return { title: a?.name ?? 'Journey' };
}

const RUN_STATUS: Record<string, { label: string; tone: Tone }> = {
  waiting: { label: 'Waiting', tone: 'info' },
  running: { label: 'Running', tone: 'brand' },
  completed: { label: 'Completed', tone: 'neutral' },
  exited: { label: 'Exited', tone: 'neutral' },
  failed: { label: 'Failed', tone: 'danger' },
  holdout: { label: 'Control group', tone: 'warning' },
};

interface RunRow {
  id: string; who: string; phone?: string; customerId?: string; status: string; enteredAt: string; nextAt?: string;
  step: number; converted?: { orderId: string; value: number }; exitReason?: string;
  log: Array<{ at: string; event: string; detail?: string; stepId?: string }>;
}

export default async function JourneyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireWorkspace();
  if (!mongoose.Types.ObjectId.isValid(id)) notFound();
  const a = await Automation.findOne({ _id: new mongoose.Types.ObjectId(id), workspaceId: ctx.ws }).lean();
  if (!a) notFound();
  const editable = canEdit(ctx.role);

  const subjectKind = TRIGGER_INFO[a.trigger.type].subject;
  const [tpl, settings, sample, runs, statusCounts] = await Promise.all([
    loadTemplates(ctx.workspaceId),
    getSettings(ctx.workspaceId),
    sampleSubject(ctx.workspaceId, subjectKind),
    AutomationRun.find({ automationId: a._id, workspaceId: ctx.ws }).sort({ enteredAt: -1 }).limit(50).lean(),
    AutomationRun.aggregate<{ _id: string; n: number }>([{ $match: { automationId: a._id, workspaceId: ctx.ws } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const sampleCtx: MessageContext = sample ? await buildContext(ctx.workspaceId, { subject: sample.subject }) : {};
  const plainSample = JSON.parse(JSON.stringify(sampleCtx)) as MessageContext;

  const keys = [...new Set(runs.map((r) => r.subject?.customerKey).filter((k): k is string => !!k))];
  const customers = keys.length ? await Customer.find({ workspaceId: ctx.ws, customerKey: { $in: keys } }).select('_id customerKey').lean() : [];
  const custId = new Map(customers.map((c) => [c.customerKey, String(c._id)]));

  const live = a.status === 'active';
  const issues = live ? [] : activationErrors(a, tpl.connected ? tpl.templates : null).filter((e) => tpl.connected || !e.startsWith('Could not load'));
  const counts = Object.fromEntries(statusCounts.map((s) => [s._id, s.n]));
  const inFlight = (counts.waiting ?? 0) + (counts.running ?? 0);
  const s = a.stats ?? { entered: 0, heldOut: 0, converted: 0, revenue: 0, messagesSent: 0, failed: 0, heldOutConverted: 0 };
  const treated = (s.entered ?? 0) - (s.heldOut ?? 0);
  const lift = holdoutLift({ entered: s.entered ?? 0, heldOut: s.heldOut ?? 0, converted: s.converted ?? 0, heldOutConverted: s.heldOutConverted ?? 0 });
  const preset = a.preset && a.preset in PRESET_BY_KEY ? PRESET_BY_KEY[a.preset as PresetKey] : null;

  const rows: RunRow[] = runs.map((r) => ({
    id: String(r._id),
    who: r.subject?.name || maskPhone(r.subject?.phone) || 'Shopper',
    phone: r.subject?.phone,
    customerId: r.subject?.customerKey ? custId.get(r.subject.customerKey) : undefined,
    status: r.status,
    enteredAt: r.enteredAt.toISOString(),
    nextAt: r.status === 'waiting' ? r.nextAt?.toISOString() : undefined,
    step: r.stepIndex,
    converted: r.converted?.orderId ? { orderId: r.converted.orderId, value: r.converted.value } : undefined,
    exitReason: r.exitReason,
    log: (r.log ?? []).slice(-12).map((l) => ({ at: new Date(l.at).toISOString(), event: l.event, detail: l.detail, stepId: l.stepId })),
  }));

  const cols: Column<RunRow>[] = [
    {
      key: 'who', label: 'Shopper', render: (r) => (
        <div>
          {r.customerId ? <Link href={`/app/customers/${r.customerId}`} className="font-medium hover:text-brand">{r.who}</Link> : <span className="font-medium">{r.who}</span>}
          {r.phone && r.who !== maskPhone(r.phone) && <p className="num text-[12px] text-ink-3">{maskPhone(r.phone)}</p>}
        </div>
      ),
    },
    { key: 'entered', label: 'Entered', render: (r) => <span title={dateTime(r.enteredAt, settings.timezone)}>{timeAgo(r.enteredAt)}</span> },
    {
      key: 'status', label: 'Status', render: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={RUN_STATUS[r.status]?.tone ?? 'neutral'}>{RUN_STATUS[r.status]?.label ?? r.status}</Badge>
          {r.converted && <Badge tone="success">Ordered · {formatInr(r.converted.value)}</Badge>}
        </div>
      ),
    },
    {
      key: 'where', label: 'Where', render: (r) => (
        <span className="text-[12.5px] text-ink-2">
          {r.status === 'waiting' && r.nextAt ? `Step ${r.step + 1} ${timeAgo(r.nextAt)}` : r.exitReason ?? (r.status === 'completed' ? 'Finished' : r.status === 'holdout' ? 'No messages' : `Step ${r.step + 1}`)}
        </span>
      ),
    },
    {
      key: 'log', label: 'Activity', render: (r) => (
        <details className="group text-[12px]">
          <summary className="cursor-pointer list-none text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
            {r.log.at(-1)?.event.replace(/_/g, ' ') ?? '—'}{r.log.at(-1)?.detail ? `: ${r.log.at(-1)!.detail!.slice(0, 48)}` : ''} <span className="text-ink-4">({r.log.length})</span>
          </summary>
          <ol className="mt-2 flex flex-col gap-1 border-l border-line pl-3">
            {r.log.map((l, i) => (
              <li key={i} className="text-ink-3">
                <span className="num text-ink-4">{dateTime(l.at, settings.timezone)}</span> · <span className="font-medium text-ink-2">{l.event.replace(/_/g, ' ')}</span>{l.detail && <> · {l.detail}</>}
              </li>
            ))}
          </ol>
        </details>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <Link href="/app/journeys" className="inline-flex w-fit items-center gap-1.5 text-[12.5px] text-ink-3 hover:text-ink"><ArrowLeft className="size-3.5" />Journeys</Link>
      <PageHeader
        icon={G.Journey}
        title={a.name}
        eyebrow={describeTrigger(a.trigger, (t) => TIERS[t as Tier]?.label ?? t)}
        description={live
          ? <>Live since {dateTime(a.activatedAt ?? a.updatedAt, settings.timezone)}. {formatCount(inFlight)} shopper{inFlight === 1 ? '' : 's'} in it right now.</>
          : a.status === 'paused' ? <>Paused. {formatCount(inFlight)} shopper{inFlight === 1 ? '' : 's'} are held where they are until you switch it back on.</>
          : <>Draft. Nothing is sent until you switch it on.</>}
        actions={
          <>
            <label className="flex items-center gap-2 rounded-lg bg-surface px-3 py-1.5 text-[13px] font-medium ring-1 ring-line">
              <AutoSwitch action={setJourneyActive.bind(null, id)} defaultChecked={live} label="Live" disabled={!editable} />
              {live ? 'Live' : 'Off'}
            </label>
            {editable && (
              <ActionButton action={deleteJourney.bind(null, id)} variant="danger" size="md" confirm={`Delete “${a.name}”? Shoppers in it stop immediately. Stats are lost.`}>
                <Trash2 className="size-3.5" />Delete
              </ActionButton>
            )}
          </>
        }
      />

      {!live && issues.length > 0 && (
        <Notice tone="warning" title="Before you switch this on">
          <ul className="mt-1 list-disc pl-4">{issues.slice(0, 6).map((e) => <li key={e}>{e}</li>)}</ul>
        </Notice>
      )}
      {preset && (
        <Notice tone="brand" title={`Template to create in Zaptick: ${preset.templateCategory === 'UTILITY' ? 'Utility' : 'Marketing'} category`}>
          {preset.templateHint}{a.preset === 'cod_confirmation' && ' Replies of “Yes/Haan” or “No/Nahi” are understood too, but button payloads are the most reliable.'}
        </Notice>
      )}

      {(s.entered ?? 0) > 0 && (
        <StatGrid items={[
          { label: 'Shoppers entered', value: formatCount(treated), hint: (s.heldOut ?? 0) > 0 ? `+${formatCount(s.heldOut ?? 0)} in control group` : undefined },
          { label: 'Ordered', value: a.exitOnOrder ? formatCount(s.converted ?? 0) : 'n/a', hint: a.exitOnOrder ? `${pct(s.converted ?? 0, treated)} of entered` : 'Doesn’t stop on order' },
          { label: 'Revenue', value: a.exitOnOrder ? formatInr(s.revenue ?? 0) : 'n/a', tone: (s.revenue ?? 0) > 0 ? 'good' : undefined, hint: lift ? `${lift.liftPts >= 0 ? '+' : ''}${lift.liftPts.toFixed(1)} pts vs control (${pct(s.heldOutConverted ?? 0, s.heldOut ?? 0)})` : (a.holdout > 0 && a.exitOnOrder ? 'Lift shows at 30+ per group' : undefined) },
          { label: 'Messages sent', value: formatCount(s.messagesSent ?? 0), hint: (s.failed ?? 0) > 0 ? `${formatCount(s.failed ?? 0)} failed` : undefined, tone: (s.failed ?? 0) > (s.messagesSent ?? 0) * 0.1 && (s.failed ?? 0) > 5 ? 'bad' : undefined },
        ]} />
      )}

      <Builder
        id={id}
        initial={{ name: a.name, trigger: { type: a.trigger.type, config: (a.trigger.config ?? {}) as Record<string, unknown> }, steps: JSON.parse(JSON.stringify(a.steps ?? [])), exitOnOrder: a.exitOnOrder, holdout: a.holdout ?? 0 }}
        templates={tpl.templates}
        templatesError={tpl.connected && !tpl.templates ? tpl.error : undefined}
        connected={tpl.connected}
        sample={plainSample}
        sampleLabel={sample?.label}
        stepStats={JSON.parse(JSON.stringify(a.stepStats ?? {})) as Record<string, StepStat>}
        editable={editable}
        maxDiscountPct={settings.recovery.maxDiscountPct}
        tiers={TIER_ORDER.map((t) => ({ id: t, label: TIERS[t].label }))}
        live={live}
      />

      <Card pad={false} title="Recent shoppers" description={runs.length ? `Latest ${runs.length} of ${formatCount(Object.values(counts).reduce((x, y) => x + y, 0))} runs. Open a row's activity to see each step.` : undefined}>
        <DataTable
          columns={cols}
          rows={rows}
          rowKey={(r) => r.id}
          empty={live ? 'No one has entered yet. Shoppers appear here the moment the trigger fires.' : 'No one has entered yet. Switch the journey on to start.'}
        />
      </Card>
    </div>
  );
}
