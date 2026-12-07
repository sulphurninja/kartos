import { BRAND } from '@/lib/brand';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { ActionButton } from '@/components/ui/forms';
import { Progress, cx } from '@/components/ui/kit';
import { setChecklistDismissed } from './actions';

export interface SetupStep { id: string; label: string; body: string; done: boolean; href: string; cta: string; optional?: boolean }

/** The getting-started list on Home. Every tick is read from real state. */
export function SetupChecklist({ steps, canDismiss }: { steps: SetupStep[]; canDismiss: boolean }) {
  const required = steps.filter((s) => !s.optional);
  const done = required.filter((s) => s.done).length;
  return (
    <section className="rise rise-1 overflow-hidden rounded-xl bg-surface shadow-card ring-1 ring-line">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-line px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-[14px] font-semibold">Finish setting up {BRAND.name}</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-3"><span className="num">{done} of {required.length}</span> done. Each step unlocks more of the product.</p>
        </div>
        <div className="w-40"><Progress value={(done / Math.max(required.length, 1)) * 100} tone="success" /></div>
        {canDismiss && <ActionButton action={setChecklistDismissed.bind(null, true)} variant="ghost">Hide</ActionButton>}
      </div>
      <ol className="grid sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((s) => (
          <li key={s.id} className="border-b border-line sm:[&:nth-child(odd)]:border-r lg:[&:nth-child(odd)]:border-r-0 lg:[&:not(:nth-child(3n))]:border-r">
            <Link href={s.href} className={cx('flex h-full gap-3 px-5 py-4 transition-colors hover:bg-surface-2/60', s.done && 'opacity-70')}>
              <span className={cx('mt-0.5 grid size-5 shrink-0 place-items-center rounded-full', s.done ? 'bg-success text-white' : 'ring-1 ring-line-strong')}>
                {s.done && <Check className="size-3" strokeWidth={3} />}
              </span>
              <span className="min-w-0">
                <span className={cx('block text-[13.5px] font-medium', s.done && 'line-through decoration-ink-4')}>
                  {s.label}{s.optional && <span className="ml-1.5 text-[11.5px] font-normal text-ink-3">optional</span>}
                </span>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-ink-3">{s.body}</span>
                {!s.done && <span className="mt-1.5 block text-[12.5px] font-medium text-brand">{s.cta} →</span>}
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
