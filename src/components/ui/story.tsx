/**
 * Story pages: every page reads top to bottom as an answer, not a dashboard.
 *
 *   KeyNumbers    at most three numbers, each labelled as a sentence
 *   Section       numbered chapters: the picture, how Kartos handles it, next step
 *   HowItWorks    the automation as a few plain steps
 *   DropFunnel    a funnel that says how many were lost at each step
 *   Details       tables and settings, folded away until wanted
 *   Term          jargon with a plain meaning on hover
 *
 * Server-safe (no hooks) so pages stay server components.
 */
import { ChevronDown } from 'lucide-react';
import { Badge, cx } from './kit';

type Tone = 'good' | 'bad' | 'neutral' | 'brand';
const HL: Record<Tone, string> = {
  good: 'bg-success-bg text-success-text',
  bad: 'bg-danger-bg text-danger',
  neutral: 'bg-surface-2 text-ink ring-1 ring-line',
  brand: 'bg-brand-subtle text-brand',
};

/** A number inside a sentence, tinted by what it means. */
export function Hl({ tone = 'neutral', children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={cx('num whitespace-nowrap rounded-md px-1.5 py-px font-semibold', HL[tone])}>{children}</span>;
}

/** Jargon, explained on hover or focus. Keep `means` to one plain sentence. */
export function Term({ children, means }: { children: React.ReactNode; means: string }) {
  return (
    <span tabIndex={0} className="group/term relative cursor-help underline decoration-ink-4 decoration-dotted underline-offset-[3px] outline-none">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-[calc(100%+6px)] left-1/2 z-30 w-60 -translate-x-1/2 translate-y-1 rounded-lg bg-ink px-3 py-2 text-left text-[12px] font-normal leading-snug text-canvas no-underline opacity-0 shadow-pop transition-[opacity,transform] duration-150 group-hover/term:translate-y-0 group-hover/term:opacity-100 group-focus/term:translate-y-0 group-focus/term:opacity-100"
      >
        {means}
      </span>
    </span>
  );
}

/** Up to three numbers. `label` is a sentence fragment that finishes the number. */
export function KeyNumbers({
  items,
}: {
  items: Array<{ value: string; label: string; tone?: Tone; note?: string }>;
}) {
  return (
    <div className="rise rise-1 grid overflow-hidden rounded-xl bg-surface shadow-card ring-1 ring-line sm:grid-cols-3">
      {items.slice(0, 3).map((it) => (
        <div key={it.label} className="border-line px-6 py-5 [&:not(:last-child)]:border-b sm:[&:not(:last-child)]:border-b-0 sm:[&:not(:last-child)]:border-r">
          <p className={cx('num text-[28px] font-semibold leading-none tracking-[-0.025em]', it.tone === 'good' && 'text-success-text', it.tone === 'bad' && 'text-danger', it.tone === 'brand' && 'text-brand')}>
            {it.value}
          </p>
          <p className="mt-2 text-[13.5px] leading-snug text-ink-2">{it.label}</p>
          {it.note && <p className="mt-1.5 text-[12px] text-ink-3">{it.note}</p>}
        </div>
      ))}
    </div>
  );
}

/** A numbered chapter of the page. */
export function Section({
  n,
  title,
  hint,
  action,
  children,
  className,
}: {
  n?: number;
  title: string;
  hint?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cx('rise rise-2', className)}>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-start gap-3">
          {n != null && (
            <span className="num mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-ink text-[11.5px] font-semibold text-canvas">{n}</span>
          )}
          <div>
            <h2 className="text-[16px] font-semibold tracking-[-0.01em]">{title}</h2>
            {hint && <p className="mt-0.5 text-[13px] text-ink-3">{hint}</p>}
          </div>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A plain white panel for a section's picture. */
export function Panel({ children, className, pad = true }: { children: React.ReactNode; className?: string; pad?: boolean }) {
  return <div className={cx('overflow-hidden rounded-xl bg-surface shadow-card ring-1 ring-line', pad && 'p-6', className)}>{children}</div>;
}

/** Automation as a short chain of plain steps, left to right. */
export function HowItWorks({
  steps,
}: {
  steps: Array<{ when?: string; title: string; body: string; result?: string }>;
}) {
  return (
    <ol className="grid gap-3" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(180px, 1fr))` }}>
      {steps.map((s, i) => (
        <li key={s.title} className="relative flex flex-col rounded-xl bg-surface p-5 shadow-card ring-1 ring-line">
          <div className="flex items-center gap-2">
            <span className="num grid size-6 place-items-center rounded-full bg-brand-subtle text-[11.5px] font-semibold text-brand">{i + 1}</span>
            {s.when && <span className="text-[12px] font-medium text-ink-3">{s.when}</span>}
          </div>
          <p className="mt-3 text-[14px] font-semibold leading-snug">{s.title}</p>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{s.body}</p>
          {s.result && <p className="mt-auto pt-3 text-[12.5px] font-medium text-success-text">{s.result}</p>}
          {i < steps.length - 1 && (
            <span aria-hidden className="absolute -right-[11px] top-1/2 z-10 hidden size-5 -translate-y-1/2 place-items-center rounded-full bg-canvas text-[11px] text-ink-3 ring-1 ring-line lg:grid">→</span>
          )}
        </li>
      ))}
    </ol>
  );
}

const pct = (f: number) => (f < 0.1 ? `${(f * 100).toFixed(1)}%` : `${Math.round(f * 100)}%`);

/**
 * A funnel that answers "where do I lose people?": each bar is the share
 * still here, and the gap between bars says how many left and roughly why.
 */
export function DropFunnel({
  steps,
}: {
  steps: Array<{ label: string; value: number; lostBecause?: string }>;
}) {
  const top = steps[0]?.value || 1;
  const drops = steps.slice(1).map((s, i) => steps[i]!.value - s.value);
  const worst = Math.max(...drops);
  return (
    <div className="flex flex-col">
      {steps.map((s, i) => {
        const lost = i > 0 ? steps[i - 1]!.value - s.value : 0;
        return (
          <div key={s.label}>
            {i > 0 && (
              <div className="flex items-center gap-2 py-1.5 pl-[152px] text-[12px]">
                <span className={cx('num font-semibold', lost === worst ? 'text-danger' : 'text-ink-3')}>−{lost.toLocaleString('en-IN')} left</span>
                {s.lostBecause && <span className="text-ink-3">· {s.lostBecause}</span>}
                {lost === worst && <Badge tone="danger">Biggest drop</Badge>}
              </div>
            )}
            <div className="grid grid-cols-[140px_1fr] items-center gap-3">
              <span className="text-[13px] text-ink-2">{s.label}</span>
              {/* Narrow bars (steep funnels) carry their numbers outside so they stay readable. */}
              <div className="flex h-8 items-center gap-2.5 rounded-lg bg-surface-2">
                <div
                  className={cx('flex h-full shrink-0 items-center justify-between rounded-lg px-3', i === steps.length - 1 ? 'bg-brand text-brand-fg' : 'bg-brand-subtle text-brand')}
                  style={{ width: `${Math.max((s.value / top) * 100, 1.5)}%` }}
                >
                  {s.value / top >= 0.22 && (
                    <>
                      <span className="num text-[12.5px] font-semibold">{s.value.toLocaleString('en-IN')}</span>
                      <span className="num text-[11.5px] opacity-75">{pct(s.value / top)}</span>
                    </>
                  )}
                </div>
                {s.value / top < 0.22 && (
                  <span className="num whitespace-nowrap text-[12.5px] font-semibold text-brand">
                    {s.value.toLocaleString('en-IN')} <span className="font-normal text-ink-3">· {pct(s.value / top)}</span>
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Tables and settings, closed by default so the story stays short. */
export function Details({ summary, hint, children, open }: { summary: string; hint?: string; children: React.ReactNode; open?: boolean }) {
  return (
    <details open={open} className="group/details rise rise-3 overflow-hidden rounded-xl bg-surface shadow-card ring-1 ring-line">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-6 py-4 transition-colors hover:bg-surface-2/60 [&::-webkit-details-marker]:hidden">
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold">{summary}</p>
          {hint && <p className="mt-0.5 text-[12.5px] text-ink-3">{hint}</p>}
        </div>
        <ChevronDown className="size-4 text-ink-3 transition-transform duration-200 group-open/details:rotate-180" />
      </summary>
      <div className="border-t border-line">{children}</div>
    </details>
  );
}
