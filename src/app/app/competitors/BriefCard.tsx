import Link from 'next/link';
import type { ICompetitorBrief } from '@/models/CompetitorBrief';
import { Card, cx } from '@/components/ui/kit';
import { ActionButton } from '@/components/ui/forms';
import { generateBriefNow } from './actions';

const fmt = (d: Date) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** The latest weekly competitor brief, with the suggested moves first. */
export function BriefCard({ brief, editable, aiReady }: { brief: Pick<ICompetitorBrief, 'headline' | 'sections' | 'moves' | 'quiet' | 'periodStart' | 'periodEnd' | 'createdAt'> | null; editable: boolean; aiReady: boolean }) {
  const action = editable ? <ActionButton action={generateBriefNow} variant="ghost">{brief ? 'Rewrite now' : 'Write it now'}</ActionButton> : undefined;
  if (!brief) {
    return (
      <Card title="Weekly brief" action={action}>
        <p className="text-[13px] text-ink-2">
          Every week Kartos sums up what your competitors launched, stopped and discounted, in their ads and their catalogue, and suggests what to do about it.
          {aiReady ? ' The first one is written automatically after a week of tracking.' : ' Connect AI in Integrations for the written brief.'}
        </p>
      </Card>
    );
  }
  const active = brief.sections.filter((s) => s.summary || s.facts.launched || s.facts.stopped || s.facts.catalogChanges);
  return (
    <Card
      title="Weekly brief"
      description={`${fmt(brief.periodStart)} – ${fmt(brief.periodEnd)}`}
      action={action}
    >
      <p className="font-display text-[17px] font-semibold leading-snug tracking-[-0.01em]">{brief.headline}</p>

      {brief.moves.length > 0 && (
        <ol className="mt-4 grid gap-2.5 md:grid-cols-2">
          {brief.moves.map((m, i) => (
            <li key={i} className="flex gap-3 rounded-xl bg-surface-2 p-3.5 ring-1 ring-line">
              <span className="num grid size-6 shrink-0 place-items-center rounded-full bg-[var(--midnight)] text-[11.5px] font-semibold text-white">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-semibold">{m.title}</p>
                <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-2">{m.detail}</p>
                {(m.adId || m.competitorId) && (
                  <div className="mt-2 flex gap-3 text-[12px] font-medium">
                    {m.adId && editable && <a href={`/app/remix?ad=${m.adId}`} className="text-ink underline decoration-[var(--lime)] decoration-2 underline-offset-4 hover:decoration-ink">Make our version</a>}
                    {m.competitorId && <Link href={`/app/competitors/${m.competitorId}#ads`} className="text-ink-3 hover:text-ink">See their ads</Link>}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      {active.length > 0 && (
        <div className="mt-5 grid gap-x-6 gap-y-4 border-t border-line pt-4 md:grid-cols-2">
          {active.map((s) => (
            <div key={s.competitorId}>
              <Link href={`/app/competitors/${s.competitorId}`} className="text-[13px] font-semibold hover:underline">{s.name}</Link>
              <p className="mt-0.5 text-[12px] text-ink-3">
                {[
                  s.facts.launched && `${s.facts.launched} new ad${s.facts.launched === 1 ? '' : 's'}`,
                  s.facts.stopped && `${s.facts.stopped} stopped`,
                  s.facts.winners && `${s.facts.winners} long-running`,
                  s.facts.catalogChanges && `${s.facts.catalogChanges} catalogue change${s.facts.catalogChanges === 1 ? '' : 's'}`,
                ].filter(Boolean).join(' · ') || 'No changes'}
              </p>
              {s.summary && <p className={cx('mt-1.5 text-[12.5px] leading-relaxed text-ink-2')}>{s.summary}</p>}
              {s.facts.offers.length > 0 && <p className="mt-1.5 text-[12px] text-ink-3">Offers running: {s.facts.offers.slice(0, 4).join(' · ')}</p>}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
