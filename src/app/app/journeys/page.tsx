import { CheckCircle2 } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { canEdit, requireWorkspace } from '@/lib/auth/guard';
import { getCredentials } from '@/lib/integrations/store';
import { PRESETS, describeTrigger } from '@/lib/automation/catalog';
import { holdoutLift } from '@/lib/automation/logic';
import { TIERS, type Tier } from '@/lib/rfm/tiers';
import { formatCount, formatInr } from '@/lib/format';
import Automation from '@/models/Automation';
import { Badge, Button, Card, DataTable, EmptyState, Notice, PageHeader, cx, type Column } from '@/components/ui/kit';
import { Hl, KeyNumbers, Section, Term } from '@/components/ui/story';
import { ActionButton, AutoSwitch } from '@/components/ui/forms';
import { installPresetAction, setJourneyActive } from './actions';
import { NewJourney } from './NewJourney';

export const metadata = { title: 'Journeys' };
export const dynamic = 'force-dynamic';

interface Row {
  id: string; name: string; trigger: string; status: 'draft' | 'active' | 'paused'; preset?: string;
  entered: number; heldOut: number; converted: number; revenue: number; sent: number; failed: number;
  lift: ReturnType<typeof holdoutLift>; holdout: number; exitOnOrder: boolean; messageSteps: number;
}

const tierLabel = (id: string) => TIERS[id as Tier]?.label ?? id;
const pct = (f: number) => `${(f * 100).toFixed(f < 0.1 ? 1 : 0)}%`;

export default async function JourneysPage() {
  const ctx = await requireWorkspace();
  const editable = canEdit(ctx.role);
  const [zaptick, docs] = await Promise.all([
    getCredentials(ctx.workspaceId, 'zaptick'),
    Automation.find({ workspaceId: ctx.ws }).sort({ status: 1, updatedAt: -1 }).lean(),
  ]);
  const connected = !!zaptick?.secrets.apiKey;

  const rows: Row[] = docs.map((a) => ({
    id: String(a._id), name: a.name, status: a.status, preset: a.preset,
    trigger: describeTrigger(a.trigger, tierLabel),
    entered: a.stats?.entered ?? 0, heldOut: a.stats?.heldOut ?? 0, converted: a.stats?.converted ?? 0,
    revenue: a.stats?.revenue ?? 0, sent: a.stats?.messagesSent ?? 0, failed: a.stats?.failed ?? 0,
    lift: holdoutLift({ entered: a.stats?.entered ?? 0, heldOut: a.stats?.heldOut ?? 0, converted: a.stats?.converted ?? 0, heldOutConverted: a.stats?.heldOutConverted ?? 0 }),
    holdout: a.holdout ?? 0, exitOnOrder: a.exitOnOrder, messageSteps: (a.steps ?? []).filter((s) => s.kind === 'message').length,
  }));
  const installed = new Map(rows.filter((r) => r.preset).map((r) => [r.preset!, r]));
  const live = rows.filter((r) => r.status === 'active').length;
  const totals = rows.reduce((t, r) => ({ revenue: t.revenue + r.revenue, converted: t.converted + r.converted, treated: t.treated + (r.entered - r.heldOut), sent: t.sent + r.sent }), { revenue: 0, converted: 0, treated: 0, sent: 0 });

  const cols: Column<Row>[] = [
    {
      key: 'name', label: 'Journey', render: (r) => (
        <div className="min-w-0">
          <p className="font-medium">{r.name}</p>
          <p className="text-[12px] text-ink-3">{r.trigger}</p>
        </div>
      ),
    },
    {
      key: 'status', label: 'Live', width: '90px', render: (r) => (
        <div className="relative z-10 flex items-center gap-2">
          <AutoSwitch action={setJourneyActive.bind(null, r.id)} defaultChecked={r.status === 'active'} label={`Switch ${r.name} on or off`} disabled={!editable} />
          {r.status === 'draft' && <span className="text-[11.5px] text-ink-3">Draft</span>}
        </div>
      ),
    },
    { key: 'entered', label: 'Entered', align: 'right', render: (r) => formatCount(r.entered - r.heldOut) },
    {
      key: 'converted', label: 'Ordered', align: 'right', render: (r) => {
        if (!r.exitOnOrder) return <span className="text-ink-4" title="Only journeys that stop on order count conversions">n/a</span>;
        const treated = r.entered - r.heldOut;
        return <span>{formatCount(r.converted)}{treated > 0 && <span className="ml-1.5 text-ink-3">{pct(r.converted / treated)}</span>}</span>;
      },
    },
    { key: 'revenue', label: 'Revenue', align: 'right', render: (r) => (r.exitOnOrder ? <span className="font-semibold">{formatInr(r.revenue)}</span> : <span className="text-ink-4">n/a</span>) },
    {
      key: 'sent', label: 'Messages', align: 'right', render: (r) => (
        <span>{formatCount(r.sent)}{r.failed > 0 && <span className="ml-1.5 text-danger">{formatCount(r.failed)} failed</span>}</span>
      ),
    },
    {
      key: 'lift', label: <Term means="Extra conversion compared with a control group that got no messages. Shown once both groups have 30+ shoppers.">Lift</Term>, align: 'right', render: (r) => {
        if (!r.lift) return <span className="text-ink-4">{r.holdout > 0 && r.exitOnOrder ? 'Measuring' : 'No control'}</span>;
        const good = r.lift.liftPts > 0;
        return <span className={cx('font-medium', good ? 'text-success-text' : 'text-danger')}>{good ? '+' : ''}{r.lift.liftPts.toFixed(1)} pts</span>;
      },
    },
  ];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        icon={G.Journey}
        title="Journeys"
        description={rows.length
          ? <>Automated WhatsApp flows that start when shoppers act. <Hl tone={live ? 'good' : 'neutral'}>{live} live</Hl> of {rows.length}{totals.revenue > 0 && <>, with <Hl tone="good">{formatInr(totals.revenue)}</Hl> in orders from shoppers who were messaged</>}.</>
          : <>Automated WhatsApp flows that start when shoppers act: an abandoned cart, a COD order, a quiet customer. Start from a proven template below.</>}
        actions={<NewJourney disabled={!editable} />}
      />

      {!connected && (
        <Notice tone="warning" icon={G.Integrations} title="Zaptick isn't connected" action={<Button size="sm" variant="primary" href="/app/integrations">Connect Zaptick</Button>}>
          Journeys send WhatsApp templates through Zaptick. You can build journeys now; switching them on needs Zaptick and approved templates.
        </Notice>
      )}

      {rows.length > 0 && totals.treated > 0 && (
        <KeyNumbers items={[
          { value: formatInr(totals.revenue), label: 'in orders from shoppers while they were in a journey', tone: 'good' },
          { value: totals.treated ? pct(totals.converted / totals.treated) : '0%', label: 'of shoppers messaged went on to order', note: 'Journeys that stop on order only' },
          { value: formatCount(totals.sent), label: 'WhatsApp messages sent by journeys' },
        ]} />
      )}

      {rows.length > 0 && (
        <Card pad={false} title="Your journeys" description="Switch a journey on to start entering shoppers. Paused journeys hold shoppers where they are.">
          <DataTable columns={cols} rows={rows} rowKey={(r) => r.id} href={(r) => `/app/journeys/${r.id}`} />
        </Card>
      )}

      <Section n={rows.length ? undefined : 1} title="Proven journeys for Indian D2C" hint="Tuned timing and copy guidance. Each installs as a draft; you pick your own approved templates.">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {PRESETS.map((p) => {
            const have = installed.get(p.key);
            return (
              <div key={p.key} className={cx('flex flex-col rounded-xl bg-surface p-5 shadow-card ring-1', have?.status === 'active' ? 'ring-[color-mix(in_oklab,var(--success)_35%,var(--border))]' : 'ring-line')}>
                <div className="flex items-start justify-between gap-3">
                  <p className="text-[14px] font-semibold leading-snug">{p.title}</p>
                  {have ? <Badge tone={have.status === 'active' ? 'success' : 'neutral'} dot>{have.status === 'active' ? 'Live' : have.status === 'paused' ? 'Paused' : 'Draft'}</Badge> : <Badge>{p.area}</Badge>}
                </div>
                <p className="mt-2 text-[13px] leading-relaxed text-ink-2">{p.description}</p>
                <p className="mt-2 text-[12.5px] leading-relaxed text-ink-3"><span className="font-medium text-ink-2">Why it works: </span>{p.why}</p>
                <p className="mt-3 flex-1 text-[12px] text-ink-3">
                  Template: <span className="font-medium text-ink-2">{p.templateCategory === 'UTILITY' ? 'Utility' : 'Marketing'}</span> category. {p.templateHint}
                </p>
                <div className="mt-4 flex items-center gap-2">
                  {have
                    ? <Button size="sm" href={`/app/journeys/${have.id}`} icon={CheckCircle2}>Open journey</Button>
                    : editable
                      ? <ActionButton action={installPresetAction.bind(null, p.key)} variant="primary">Add journey</ActionButton>
                      : <span className="text-[12px] text-ink-3">Ask a member to add this.</span>}
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      {rows.length === 0 && (
        <Card>
          <EmptyState
            compact
            icon={G.Journey}
            title="No journeys yet"
            body="Add one of the journeys above, or start blank with New journey. Nothing is sent until you switch it on."
            steps={[
              { label: 'Connect Zaptick', done: connected, href: '/app/integrations' },
              { label: 'Add a journey and pick approved templates' },
              { label: 'Switch it on' },
            ]}
          />
        </Card>
      )}
    </div>
  );
}
