import Link from 'next/link';
import { ImageOff } from 'lucide-react';
import type { EventKind } from '@/lib/competitors/diff';
import { formatInr } from '@/lib/format';
import { Badge, Button, type Tone } from '@/components/ui/kit';

/** Event feed rows, shared by the overview and the competitor detail page. */
export const EVENT_META: Record<EventKind, { label: string; tone: Tone; angle: string }> = {
  new_product: { label: 'New product', tone: 'info', angle: 'benefit' },
  price_drop: { label: 'Price drop', tone: 'danger', angle: 'offer' },
  price_increase: { label: 'Price increase', tone: 'success', angle: 'offer' },
  sale_started: { label: 'Sale started', tone: 'warning', angle: 'offer' },
  sale_ended: { label: 'Sale ended', tone: 'neutral', angle: 'offer' },
  out_of_stock: { label: 'Out of stock', tone: 'success', angle: 'problem_solution' },
  back_in_stock: { label: 'Back in stock', tone: 'neutral', angle: 'benefit' },
  removed: { label: 'Removed', tone: 'neutral', angle: 'benefit' },
};

export interface EventView {
  id: string;
  kind: EventKind;
  title: string;
  image?: string;
  before?: number;
  after?: number;
  change?: number;
  at: string;
  handle?: string;
  competitorId: string;
  competitorName: string;
  domain: string;
}

function detail(e: EventView): string | null {
  const pct = e.change != null ? `${e.change > 0 ? '+' : '−'}${Math.abs(Math.round(e.change * 100))}%` : '';
  switch (e.kind) {
    case 'price_drop':
    case 'price_increase':
      return e.before != null && e.after != null ? `${formatInr(e.before)} → ${formatInr(e.after)} (${pct})` : null;
    case 'sale_started':
      return e.before != null && e.after != null ? `${formatInr(e.after)}, was ${formatInr(e.before)} (${pct})` : null;
    case 'sale_ended':
      return e.after != null ? `Back to ${formatInr(e.after)}` : null;
    case 'new_product':
      return e.after != null ? `Launched at ${formatInr(e.after)}` : null;
    case 'removed':
      return e.before != null ? `Was ${formatInr(e.before)}` : null;
    default:
      return null;
  }
}

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

export function counterHref(e: EventView) {
  return `/app/studio?${new URLSearchParams({ from: `event:${e.id}`, angle: EVENT_META[e.kind].angle, channel: 'meta_ad', competitor: e.competitorId }).toString()}`;
}

export function EventList({ events, showCompetitor = true, canCounter }: { events: EventView[]; showCompetitor?: boolean; canCounter: boolean }) {
  return (
    <ul className="divide-y divide-line">
      {events.map((e) => {
        const m = EVENT_META[e.kind];
        const d = detail(e);
        return (
          <li key={e.id} className="flex items-center gap-3 px-5 py-3">
            {e.image
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={e.image} alt="" loading="lazy" className="size-10 shrink-0 rounded-md object-cover ring-1 ring-line" />
              : <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-2 text-ink-4 ring-1 ring-line"><ImageOff className="size-4" /></span>}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={m.tone}>{m.label}</Badge>
                {showCompetitor && <Link href={`/app/competitors/${e.competitorId}`} className="text-[12.5px] font-medium text-ink-2 hover:text-ink">{e.competitorName}</Link>}
                <span className="text-[12px] text-ink-3">{when(e.at)}</span>
              </div>
              <p className="mt-1 truncate text-[13.5px] font-medium">
                {e.handle && e.kind !== 'removed'
                  ? <a href={`https://${e.domain}/products/${e.handle}`} target="_blank" rel="noreferrer" className="hover:underline">{e.title}</a>
                  : e.title}
              </p>
              {d && <p className="num text-[12.5px] text-ink-2">{d}</p>}
            </div>
            {canCounter && <Button size="sm" href={counterHref(e)}>Counter this</Button>}
          </li>
        );
      })}
    </ul>
  );
}
