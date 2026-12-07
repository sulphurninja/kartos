/**
 * App UI kit. Enterprise-quiet: hairline cards, Geist type, colour only for
 * meaning. Server-safe (no hooks), so pages stay server components.
 * Interactive pieces (forms, dialogs, switches, toasts) live in ./forms.
 */
import Link from 'next/link';
import type { IconType } from '@/components/brand/glyphs';

export const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');

/* ── Page structure ────────────────────────────────────────────── */

/**
 * Every page starts here: an icon tile, the title, one plain sentence of
 * what is going on (numbers wrapped in <Hl>), and the page's actions.
 */
export function PageHeader({
  title, icon: Icon, description, actions, eyebrow, children,
}: {
  title: string;
  icon?: IconType;
  /** One or two plain sentences. Use <Hl> for the numbers that matter. */
  description?: React.ReactNode;
  actions?: React.ReactNode;
  eyebrow?: React.ReactNode;
  /** Optional row under the header (tabs, filters). */
  children?: React.ReactNode;
}) {
  return (
    <header className="rise mb-7">
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div className="flex min-w-0 max-w-[860px] items-start gap-3.5">
          {Icon && (
            <span className="glyph-on mt-0.5 grid size-11 shrink-0 place-items-center rounded-[12px] bg-surface text-ink shadow-sm ring-1 ring-line">
              <Icon className="size-[22px]" strokeWidth={1.7} />
            </span>
          )}
          <div className="min-w-0">
            {eyebrow && <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">{eyebrow}</p>}
            <h1 className="font-display text-[26px] font-semibold leading-tight tracking-[-0.03em]">{title}</h1>
            {description && <p className="mt-1.5 text-[14.5px] leading-[1.6] text-ink-2 [&_b]:font-semibold [&_b]:text-ink">{description}</p>}
          </div>
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2 pt-1">{actions}</div>}
      </div>
      {children && <div className="mt-5">{children}</div>}
    </header>
  );
}

export function Card({
  title, description, action, children, className, pad = true,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  pad?: boolean;
}) {
  return (
    <section className={cx('overflow-hidden rounded-xl bg-surface shadow-card ring-1 ring-line', className)}>
      {(title || action) && (
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            {title && <h2 className="text-[14px] font-semibold tracking-[-0.005em]">{title}</h2>}
            {description && <p className="mt-0.5 text-[12.5px] text-ink-3">{description}</p>}
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </div>
      )}
      <div className={pad ? 'p-5' : undefined}>{children}</div>
    </section>
  );
}

export function Grid({ cols = 4, children, className }: { cols?: 2 | 3 | 4; children: React.ReactNode; className?: string }) {
  const c = { 2: 'lg:grid-cols-2', 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4' }[cols];
  return <div className={cx('grid gap-4 sm:grid-cols-2', c, className)}>{children}</div>;
}

/**
 * The empty state: what this is, why it's empty, and the one thing to do.
 * Never a fake number. `steps` turns it into a short setup checklist.
 */
export function EmptyState({
  icon: Icon, title, body, action, steps, className, compact,
}: {
  icon?: IconType;
  title: string;
  body?: React.ReactNode;
  action?: React.ReactNode;
  steps?: Array<{ label: string; done?: boolean; href?: string }>;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div className={cx('flex flex-col items-center text-center', compact ? 'px-6 py-8' : 'px-6 py-14', className)}>
      {Icon && (
        <span className="glyph-on relative mb-4 grid size-14 place-items-center rounded-2xl bg-surface text-ink-2 shadow-sm ring-1 ring-line">
          <Icon className="size-7" strokeWidth={1.6} />
        </span>
      )}
      <p className="text-[14.5px] font-semibold">{title}</p>
      {body && <p className="mt-1.5 max-w-[460px] text-[13px] leading-relaxed text-ink-3">{body}</p>}
      {steps && (
        <ol className="mt-5 flex w-full max-w-[440px] flex-col gap-1.5 text-left">
          {steps.map((s, i) => {
            const inner = (
              <>
                <span className={cx('num grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold', s.done ? 'bg-success text-white' : 'bg-surface text-ink-3 ring-1 ring-line-strong')}>
                  {s.done ? '✓' : i + 1}
                </span>
                <span className={cx('text-[13px]', s.done ? 'text-ink-3 line-through' : 'text-ink')}>{s.label}</span>
                {s.href && !s.done && <span className="ml-auto shrink-0 whitespace-nowrap pl-3 text-[12px] font-medium text-brand">Set up →</span>}
              </>
            );
            return (
              <li key={s.label}>
                {s.href && !s.done
                  ? <Link href={s.href} className="flex items-center gap-2.5 rounded-lg bg-surface px-3 py-2 ring-1 ring-line transition-colors hover:ring-line-strong">{inner}</Link>
                  : <div className="flex items-center gap-2.5 rounded-lg px-3 py-2">{inner}</div>}
              </li>
            );
          })}
        </ol>
      )}
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

/** A banner for "connect X to unlock this" and other page-level notices. */
export function Notice({ tone = 'neutral', title, children, action, icon: Icon }: {
  tone?: 'neutral' | 'warning' | 'danger' | 'success' | 'brand';
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  icon?: IconType;
}) {
  const t = {
    neutral: 'bg-surface ring-line text-ink-2',
    warning: 'bg-warning-bg ring-transparent text-warning-text',
    danger: 'bg-danger-bg ring-transparent text-danger',
    success: 'bg-success-bg ring-transparent text-success-text',
    brand: 'bg-brand-subtle ring-transparent text-brand',
  }[tone];
  return (
    <div className={cx('flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-4 py-3 text-[13px] ring-1', t)}>
      {Icon && <Icon className="size-4 shrink-0" />}
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cx(Boolean(title) && 'mt-0.5', 'opacity-90')}>{children}</div>}
      </div>
      {action}
    </div>
  );
}

/** Underline tabs driven by links (?tab=…), so each tab has a URL. */
export function LinkTabs({ items, active }: { items: Array<{ href: string; label: string; count?: number; id: string }>; active: string }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-line">
      {items.map((t) => {
        const on = t.id === active;
        return (
          <Link
            key={t.id}
            href={t.href}
            scroll={false}
            className={cx(
              'relative -mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 pb-2.5 pt-1 text-[13px] font-medium transition-colors',
              on ? 'border-brand text-ink' : 'border-transparent text-ink-3 hover:text-ink',
            )}
          >
            {t.label}
            {t.count != null && <span className={cx('num rounded-full px-1.5 text-[11px]', on ? 'bg-brand-subtle text-brand' : 'bg-surface-2 text-ink-3')}>{t.count.toLocaleString('en-IN')}</span>}
          </Link>
        );
      })}
    </div>
  );
}

/* ── Numbers ───────────────────────────────────────────────────── */

/** A row of KPI tiles. Values are already formatted strings. */
export function StatGrid({ items, className }: {
  items: Array<{ label: string; value: string; delta?: number | null; invert?: boolean; hint?: React.ReactNode; spark?: number[]; tone?: 'good' | 'bad' }>;
  className?: string;
}) {
  return (
    <div className={cx('rise rise-1 grid overflow-hidden rounded-xl bg-surface shadow-card ring-1 ring-line sm:grid-cols-2', items.length >= 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3', className)}>
      {items.map((it) => {
        const good = it.delta != null && (it.invert ? it.delta <= 0 : it.delta >= 0);
        return (
          <div key={it.label} className="border-line px-5 py-4 [&:not(:last-child)]:border-b lg:[&:not(:last-child)]:border-b-0 lg:[&:not(:last-child)]:border-r">
            <p className="text-[12px] font-medium text-ink-3">{it.label}</p>
            <div className="mt-1.5 flex items-end justify-between gap-3">
              <p className={cx('num text-[24px] font-semibold leading-none tracking-[-0.025em]', it.tone === 'good' && 'text-success-text', it.tone === 'bad' && 'text-danger')}>{it.value}</p>
              {it.spark && it.spark.length > 1 && <Sparkline data={it.spark} className="h-7 w-20" tone={it.delta == null ? 'neutral' : good ? 'up' : 'down'} />}
            </div>
            <p className="mt-2 min-h-[16px] text-[12px]">
              {it.delta != null && (
                <span className={cx('num font-medium', good ? 'text-success-text' : 'text-danger')}>
                  {it.delta >= 0 ? '↑' : '↓'} {Math.abs(it.delta).toFixed(1)}%
                </span>
              )}
              {it.hint && <span className="text-ink-3">{it.delta != null ? ' · ' : ''}{it.hint}</span>}
            </p>
          </div>
        );
      })}
    </div>
  );
}

export function Stat({ label, value, delta, hint, spark, invert }: { label: string; value: string; delta?: number | null; hint?: string; spark?: number[]; invert?: boolean }) {
  return <StatGrid items={[{ label, value, delta, hint, spark, invert }]} className="sm:grid-cols-1 lg:grid-cols-1" />;
}

export function Sparkline({ data, className, tone = 'neutral' }: { data: number[]; className?: string; tone?: 'up' | 'down' | 'neutral' }) {
  if (data.length < 2) return null;
  const max = Math.max(...data);
  const min = Math.min(...data);
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * 100},${30 - ((v - min) / (max - min || 1)) * 26 - 2}`).join(' ');
  const color = tone === 'up' ? 'var(--success)' : tone === 'down' ? 'var(--danger)' : 'var(--text-3)';
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={className} aria-hidden>
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Area chart for one series, with an optional faded comparison series.
 * `labels` are x-axis ticks (a handful, evenly spaced).
 */
export function AreaChart({ data, compare, labels, height = 200, format = (v: number) => String(v) }: {
  data: number[]; compare?: number[]; labels?: string[]; height?: number; format?: (v: number) => string;
}) {
  if (data.length < 2) return <p className="py-10 text-center text-[13px] text-ink-3">Not enough data yet.</p>;
  const max = Math.max(...data, ...(compare ?? []), 1) * 1.12;
  const W = 600;
  const H = height;
  const x = (i: number, n: number) => (i / (n - 1)) * W;
  const y = (v: number) => H - (v / max) * (H - 14);
  const path = (d: number[]) => d.map((v, i) => `${i ? 'L' : 'M'}${x(i, d.length).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const line = path(data);
  return (
    <div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full" style={{ height }} aria-hidden>
          <defs>
            <linearGradient id="area-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.16" />
              <stop offset="100%" stopColor="var(--brand)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="var(--border)" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
          ))}
          {compare && compare.length > 1 && (
            <path d={path(compare)} fill="none" stroke="var(--text-4)" strokeWidth="1.5" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
          )}
          <path d={`${line} L${W},${H} L0,${H} Z`} fill="url(#area-fill)" />
          <path d={line} fill="none" stroke="var(--brand)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </svg>
        <span className="num absolute left-0 top-0 rounded bg-surface/80 px-1 text-[11px] text-ink-3">{format(max / 1.12)}</span>
      </div>
      {labels && (
        <div className="mt-2 flex justify-between text-[11px] text-ink-3">
          {labels.map((l, i) => <span key={`${l}-${i}`}>{l}</span>)}
        </div>
      )}
    </div>
  );
}

/** Vertical bars, e.g. orders per day. */
export function Bars({ data, labels, height = 160, format = (v: number) => String(v), highlightLast }: {
  data: number[]; labels?: string[]; height?: number; format?: (v: number) => string; highlightLast?: boolean;
}) {
  const max = Math.max(...data, 1);
  return (
    <div>
      <div className="flex items-end gap-[3px]" style={{ height }}>
        {data.map((v, i) => (
          <div key={i} title={format(v)} className="group relative flex h-full flex-1 items-end">
            <div
              className={cx('w-full rounded-t-[3px] transition-opacity group-hover:opacity-80', highlightLast && i === data.length - 1 ? 'bg-hit' : 'bg-brand')}
              style={{ height: `${Math.max((v / max) * 100, v > 0 ? 2 : 0)}%`, opacity: highlightLast && i !== data.length - 1 ? 0.55 : 0.85 }}
            />
          </div>
        ))}
      </div>
      {labels && <div className="mt-2 flex justify-between text-[11px] text-ink-3">{labels.map((l, i) => <span key={`${l}-${i}`}>{l}</span>)}</div>}
    </div>
  );
}

/** Horizontal bars with labels and values. */
export function BarList({ items, format = (v: number) => String(v), empty = 'Nothing to show yet.' }: {
  items: Array<{ label: React.ReactNode; value: number; color?: string; hint?: React.ReactNode; href?: string }>;
  format?: (v: number) => string;
  empty?: string;
}) {
  if (!items.length) return <p className="py-6 text-center text-[13px] text-ink-3">{empty}</p>;
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className="flex flex-col gap-3">
      {items.map((it, idx) => {
        const row = (
          <>
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
              <span className="min-w-0 truncate">{it.label}{it.hint && <span className="ml-2 text-ink-3">{it.hint}</span>}</span>
              <span className="num shrink-0 font-medium">{format(it.value)}</span>
            </div>
            <div className="h-1.5 rounded-full bg-surface-2">
              <div className="h-full rounded-full" style={{ width: `${(it.value / max) * 100}%`, background: it.color ?? 'var(--brand)' }} />
            </div>
          </>
        );
        return <li key={idx}>{it.href ? <Link href={it.href} className="block rounded-md transition-opacity hover:opacity-80">{row}</Link> : row}</li>;
      })}
    </ul>
  );
}

/** A stacked share bar (e.g. payment mix) with a legend underneath. */
export function ShareBar({ parts }: { parts: Array<{ label: string; value: number; color: string }> }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-2">
        {parts.filter((p) => p.value > 0).map((p, i) => (
          <div key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.color, marginLeft: i ? 2 : 0 }} />
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[12.5px]">
        {parts.map((p) => (
          <span key={p.label} className="inline-flex items-center gap-1.5 text-ink-2">
            <span className="size-2 rounded-full" style={{ background: p.color }} />
            {p.label} <span className="num text-ink-3">{Math.round((p.value / total) * 100)}%</span>
          </span>
        ))}
      </div>
    </div>
  );
}

export function Progress({ value, tone = 'brand' }: { value: number; tone?: 'brand' | 'success' | 'warning' | 'danger' }) {
  const color = { brand: 'var(--brand)', success: 'var(--success)', warning: 'var(--warning)', danger: 'var(--danger)' }[tone];
  return (
    <div className="h-1.5 w-full rounded-full bg-surface-2">
      <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />
    </div>
  );
}

/* ── Atoms ─────────────────────────────────────────────────────── */

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'brand';
const TONES: Record<Tone, string> = {
  neutral: 'bg-surface-2 text-ink-2 ring-line',
  success: 'bg-success-bg text-success-text ring-transparent',
  warning: 'bg-warning-bg text-warning-text ring-transparent',
  danger: 'bg-danger-bg text-danger ring-transparent',
  info: 'bg-trust-subtle text-trust ring-transparent',
  brand: 'bg-brand-subtle text-brand ring-transparent',
};

export function Badge({ tone = 'neutral', dot, children, className }: { tone?: Tone; dot?: boolean; children: React.ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[12px] font-medium ring-1', TONES[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

const BTN_BASE = 'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition-[background,box-shadow,color] duration-[120ms]';
const BTN_VARIANT = {
  primary: 'bg-brand text-brand-fg shadow-[var(--shadow-sm)] hover:bg-brand-hover',
  secondary: 'bg-surface text-ink shadow-[var(--shadow-sm)] ring-1 ring-line-strong hover:bg-surface-2',
  ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink',
  danger: 'bg-surface text-danger shadow-[var(--shadow-sm)] ring-1 ring-line-strong hover:bg-danger-bg',
};

/** Link-or-button. For form submits with pending state use SubmitButton from ./forms. */
export function Button({
  children, variant = 'secondary', href, size = 'md', icon: Icon, external, className, type = 'button',
}: {
  children?: React.ReactNode;
  variant?: keyof typeof BTN_VARIANT;
  href?: string;
  size?: 'sm' | 'md' | 'lg';
  icon?: IconType;
  external?: boolean;
  className?: string;
  type?: 'button' | 'submit';
}) {
  const cls = cx(
    BTN_BASE,
    size === 'sm' ? 'h-7 px-2.5 text-[12.5px]' : size === 'lg' ? 'h-9 px-3.5 text-[13.5px]' : 'h-8 px-3 text-[13px]',
    BTN_VARIANT[variant],
    className,
  );
  const inner = <>{Icon && <Icon className="size-3.5" strokeWidth={2} />}{children}</>;
  if (href && external) return <a href={href} target="_blank" rel="noreferrer" className={cls}>{inner}</a>;
  return href ? <Link href={href} className={cls}>{inner}</Link> : <button type={type} className={cls}>{inner}</button>;
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded-[5px] bg-sunken px-1.5 py-px font-mono text-[10.5px] text-ink-3 ring-1 ring-line">{children}</kbd>;
}

/** Channel dot + name, shared across Journeys, Campaigns and recovery. */
const CHANNEL: Record<string, string> = { WhatsApp: '#25D366', whatsapp: '#25D366', Email: '#0EA5E9', email: '#0EA5E9', SMS: '#8B5CF6', sms: '#8B5CF6', Voice: '#F59E0B', RCS: '#F43F5E' };
export function Channel({ name }: { name: string }) {
  const label = name.length <= 5 && name === name.toLowerCase() ? (name === 'sms' ? 'SMS' : name[0]!.toUpperCase() + name.slice(1)) : name;
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px]">
      <span className="size-[7px] rounded-full" style={{ background: CHANNEL[name] ?? 'var(--text-3)' }} />
      {label === 'Whatsapp' ? 'WhatsApp' : label}
    </span>
  );
}

/** A status dot with a word, for table rows. */
export function Status({ tone, children, live }: { tone: 'success' | 'warning' | 'danger' | 'neutral' | 'brand'; children: React.ReactNode; live?: boolean }) {
  const c = { success: 'bg-success', warning: 'bg-warning', danger: 'bg-danger', neutral: 'bg-ink-4', brand: 'bg-hit' }[tone];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] font-medium text-ink-2">
      <span className={cx('relative size-1.5 rounded-full', c, live && 'hit-live')} />
      {children}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-pulse rounded-lg bg-surface-2', className)} />;
}

/* ── Tables ────────────────────────────────────────────────────── */

export interface Column<T> {
  key: string;
  label: React.ReactNode;
  align?: 'left' | 'right';
  render: (row: T) => React.ReactNode;
  width?: string;
  className?: string;
}

/**
 * Dense data table. `href` makes whole rows clickable; `empty` shows when
 * there are no rows (pass an <EmptyState/> or a sentence).
 */
export function DataTable<T>({ columns, rows, rowKey, href, empty }: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  href?: (row: T) => string | undefined;
  empty?: React.ReactNode;
}) {
  if (!rows.length && empty) return typeof empty === 'string' ? <p className="px-5 py-10 text-center text-[13px] text-ink-3">{empty}</p> : <>{empty}</>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-line bg-surface-2/50 text-left">
            {columns.map((c) => (
              <th key={c.key} className={cx('whitespace-nowrap px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3 first:pl-5 last:pr-5', c.align === 'right' && 'text-right')} style={{ width: c.width }}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const link = href?.(r);
            return (
              <tr key={rowKey(r)} className={cx('group border-b border-line last:border-0 transition-colors hover:bg-surface-2/60', link && 'cursor-pointer')}>
                {columns.map((c, ci) => (
                  <td key={c.key} className={cx('relative px-4 py-3 align-middle first:pl-5 last:pr-5', c.align === 'right' && 'num text-right', c.className)}>
                    {link && ci === 0 && <Link href={link} className="absolute inset-0" aria-label="Open" />}
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Simple page-based pagination via ?page=. */
export function Pager({ page, pageSize, total, hrefFor }: { page: number; pageSize: number; total: number; hrefFor: (p: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3 text-[12.5px] text-ink-3">
      <span className="num">{from.toLocaleString('en-IN')}–{to.toLocaleString('en-IN')} of {total.toLocaleString('en-IN')}</span>
      <div className="flex gap-1.5">
        {page > 1 ? <Button size="sm" href={hrefFor(page - 1)}>Previous</Button> : <span className="h-7 rounded-lg px-2.5 leading-7 text-ink-4">Previous</span>}
        {page < pages ? <Button size="sm" href={hrefFor(page + 1)}>Next</Button> : <span className="h-7 rounded-lg px-2.5 leading-7 text-ink-4">Next</span>}
      </div>
    </div>
  );
}
