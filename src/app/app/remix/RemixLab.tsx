'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Check, Copy, Dices, Download, ImagePlus, Loader2, RefreshCw, Search, Sparkles, Wand2, X } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { btnClass, inputClass } from '@/components/ui/forms';
import { toast } from '@/components/ui/toast';
import { cx } from '@/components/ui/kit';
import type { WinnerTier } from '@/lib/competitors/score';
import { recreateAd } from '../competitors/actions';
import { remixStatus, type RemixStatus } from './actions';

/* ── Types ────────────────────────────────────────────────────── */

export interface WinnerView {
  id: string;
  competitorId: string;
  competitorName: string;
  media: string;
  isVideo: boolean;
  days: number;
  variants: number;
  platforms: string[];
  score: number;
  tier: WinnerTier;
  hook?: string;
  angle?: string;
  offer?: string;
  whyItWorks?: string;
  copy?: string;
}
interface ProductView { id: string; title: string; image?: string; price?: number }
interface RecentView { id: string; url: string; productTitle?: string; adId?: string }
type Format = 'square' | 'portrait' | 'story' | 'landscape';
type Mode = 'close' | 'fresh';
type Phase = 'setup' | 'running' | 'done' | 'failed';

const TIER: Record<WinnerTier, { label: string; chip: string }> = {
  legendary: { label: 'Legendary', chip: 'bg-[var(--lime)] text-[#0b1020] shadow-[0_0_18px_var(--hit-glow)]' },
  epic: { label: 'Epic', chip: 'bg-violet-500 text-white' },
  rare: { label: 'Rare', chip: 'bg-sky-500 text-white' },
  rising: { label: 'Rising', chip: 'bg-white/85 text-[#0b1020]' },
};
const FORMATS: Array<{ id: Format; label: string; sub: string; aspect: string; box: string }> = [
  { id: 'square', label: 'Square', sub: 'Feed 1:1', aspect: 'aspect-square', box: 'h-7 w-7' },
  { id: 'portrait', label: 'Portrait', sub: 'Feed 2:3', aspect: 'aspect-[2/3]', box: 'h-8 w-[22px]' },
  { id: 'story', label: 'Story', sub: 'Reels 9:16', aspect: 'aspect-[9/16]', box: 'h-9 w-5' },
  { id: 'landscape', label: 'Landscape', sub: 'Wide 3:2', aspect: 'aspect-[3/2]', box: 'h-[22px] w-8' },
];
const STAGES = [
  { id: 'reading', label: 'Reading their ad', icon: Search },
  { id: 'writing', label: 'Writing your copy', icon: G.Text },
  { id: 'painting', label: 'Painting your version', icon: G.Image },
  { id: 'finishing', label: 'Final touches', icon: Sparkles },
] as const;
const TIPS = [
  'Ads that run 30+ days are usually profitable: brands switch losers off fast.',
  'Post 2–3 remixes side by side and let Meta find the winner.',
  'Your product photo is the reference, so the pack in the ad is exactly yours.',
  'One clear offer in big type beats three small ones in a busy feed.',
  'Their logo, coupon codes and faces never carry over, so the ad is safe to run.',
];
const PLATFORM: Record<string, string> = { FACEBOOK: 'FB', INSTAGRAM: 'IG', MESSENGER: 'Msg', THREADS: 'Th', AUDIENCE_NETWORK: 'AN' };

/* ── Small pieces ─────────────────────────────────────────────── */

function ScoreRing({ score, size = 38 }: { score: number; size?: number }) {
  const r = size / 2 - 3;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative grid place-items-center rounded-full bg-[#0b1020]/80 backdrop-blur" style={{ width: size, height: size }} title={`Winner score ${score}/100`}>
      <svg width={size} height={size} className="absolute inset-0 -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="3" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--lime)" strokeWidth="3" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} className="transition-[stroke-dashoffset] duration-700" />
      </svg>
      <span className="num relative text-[11.5px] font-bold text-white">{score}</span>
    </span>
  );
}

function StepHead({ n, title, done, sub }: { n: number; title: string; done: boolean; sub?: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className={cx('grid size-7 shrink-0 place-items-center rounded-full text-[12px] font-bold transition-all duration-300', done ? 'bg-[var(--lime)] text-[#0b1020] kx-pop' : 'bg-surface-2 text-ink-2 ring-1 ring-line')}>
        {done ? <Check className="size-3.5" strokeWidth={3} /> : n}
      </span>
      <div>
        <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
        {sub && <p className="text-[12px] text-ink-3">{sub}</p>}
      </div>
    </div>
  );
}

function Confetti() {
  const pieces = useMemo(() => Array.from({ length: 70 }, (_, i) => {
    const angle = Math.random() * Math.PI * 2;
    const dist = 120 + Math.random() * 260;
    return {
      key: i,
      style: {
        '--x': `${Math.cos(angle) * dist}px`,
        '--y': `${Math.sin(angle) * dist + 140}px`,
        '--r': `${(Math.random() - 0.5) * 900}deg`,
        background: ['var(--lime)', '#ffffff', '#8b5cf6', '#38bdf8', '#f59e0b'][i % 5],
        animationDelay: `${Math.random() * 120}ms`,
      } as React.CSSProperties,
    };
  }), []);
  return <div aria-hidden className="kx-confetti pointer-events-none absolute inset-0 z-30 overflow-visible">{pieces.map((p) => <i key={p.key} style={p.style} />)}</div>;
}

/** An Instagram-style sponsored post, so the merchant sees the ad where it will run. */
function PostFrame({ brand, format, caption, cta, children }: { brand: string; format: Format; caption?: React.ReactNode; cta?: string; children: React.ReactNode }) {
  const aspect = FORMATS.find((f) => f.id === format)!.aspect;
  return (
    <div className="overflow-hidden rounded-[22px] bg-white text-[#0b1020] shadow-pop ring-1 ring-black/5">
      <div className="flex items-center gap-2 px-3 py-2.5">
        <span className="grid size-7 place-items-center rounded-full bg-[#0b1020] text-[11px] font-bold text-[var(--lime)]">{(brand || 'Y')[0]!.toUpperCase()}</span>
        <div className="min-w-0 leading-tight">
          <p className="truncate text-[12.5px] font-semibold">{brand || 'Your brand'}</p>
          <p className="text-[10.5px] text-[#6b7490]">Sponsored</p>
        </div>
        <span className="ml-auto text-[16px] leading-none text-[#6b7490]">···</span>
      </div>
      <div className={cx('relative w-full overflow-hidden bg-[#eef0f4]', format === 'story' ? 'aspect-[4/5]' : aspect)}>{children}</div>
      <div className="flex items-center justify-between bg-[#f4f5f7] px-3 py-2.5">
        <span className="text-[12px] font-semibold">{cta || 'Shop now'}</span>
        <ArrowRight className="size-3.5" />
      </div>
      <div className="min-h-[58px] px-3 py-2.5 text-[12px] leading-relaxed">{caption}</div>
    </div>
  );
}

function Typewriter({ text }: { text: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    setN(0);
    const t = setInterval(() => setN((v) => (v >= text.length ? (clearInterval(t), v) : v + 2)), 18);
    return () => clearInterval(t);
  }, [text]);
  return <span className="whitespace-pre-line">{text.slice(0, n)}{n < text.length && <span className="ml-px inline-block h-3 w-[2px] animate-pulse bg-[#0b1020] align-middle" />}</span>;
}

/* ── The Lab ──────────────────────────────────────────────────── */

export function RemixLab({ winners, products, brand: initialBrand, stats, recent: initialRecent, initialAdId, resume, ready, blocked, editable }: {
  winners: WinnerView[];
  products: ProductView[];
  brand?: string;
  stats: { week: number; goal: number; total: number };
  recent: RecentView[];
  initialAdId?: string;
  resume?: { id: string; format: string };
  ready: boolean;
  /** Why generation cannot run right now (e.g. the platform's AI credits ran out), from the last failed remix. */
  blocked?: string;
  editable: boolean;
}) {
  const router = useRouter();
  const [adId, setAdId] = useState(initialAdId ?? winners[0]?.id);
  const [filter, setFilter] = useState<string>('all');
  const [productId, setProductId] = useState<string>(products[0]?.id ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [productName, setProductName] = useState('');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<Mode>('close');
  const [format, setFormat] = useState<Format>((resume?.format as Format) ?? 'square');
  const [sameOffer, setSameOffer] = useState(false);
  const [brand, setBrand] = useState(initialBrand ?? '');
  const [direction, setDirection] = useState('');
  const [showDirection, setShowDirection] = useState(false);
  const [drag, setDrag] = useState(false);
  const [dice, setDice] = useState(0);

  const [phase, setPhase] = useState<Phase>(resume ? 'running' : 'setup');
  const [jobId, setJobId] = useState<string | undefined>(resume?.id);
  const [status, setStatus] = useState<RemixStatus | null>(null);
  const [startedAt, setStartedAt] = useState<number>(() => Date.now());
  const [elapsed, setElapsed] = useState(0);
  const [tip, setTip] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [compare, setCompare] = useState(50);
  const [comparing, setComparing] = useState(false);
  const [week, setWeek] = useState(stats.week);
  const [recent, setRecent] = useState(initialRecent);
  const [celebrate, setCelebrate] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLElement>(null);

  const ad = winners.find((w) => w.id === adId);
  const competitorsList = useMemo(() => [...new Map(winners.map((w) => [w.competitorId, w.competitorName])).entries()], [winners]);
  const shown = filter === 'all' ? winners : winners.filter((w) => w.competitorId === filter);
  const product = products.find((p) => p.id === productId);
  const productsShown = query ? products.filter((p) => p.title.toLowerCase().includes(query.toLowerCase())) : products;
  const uploading = !productId;

  const step1 = !!ad;
  const step2 = !!product || (!!file && productName.trim().length > 1);
  const step3 = brand.trim().length > 1;
  const canGo = ready && editable && step1 && step2 && step3 && !submitting;

  /* Polling while a remix renders. */
  useEffect(() => {
    if (phase !== 'running' || !jobId) return;
    let alive = true;
    const tick = async () => {
      const r = await remixStatus(jobId);
      if (!alive) return;
      if (!r.ok) { setPhase('failed'); setStatus({ status: 'failed', error: r.error }); return; }
      setStatus(r.data!);
      if (r.data!.status === 'ready') {
        setPhase('done');
        setCelebrate(true);
        setWeek((w) => w + 1);
        if (r.data!.url) setRecent((list) => [{ id: jobId, url: r.data!.url!, productTitle: product?.title ?? productName, adId }, ...list].slice(0, 8));
        setTimeout(() => setCelebrate(false), 1800);
        router.refresh();
      } else if (r.data!.status === 'failed') setPhase('failed');
    };
    tick();
    const t = setInterval(tick, 2000);
    return () => { alive = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, jobId]);

  useEffect(() => {
    if (phase !== 'running') return;
    const t = setInterval(() => setElapsed(Math.round((Date.now() - startedAt) / 1000)), 500);
    const s = setInterval(() => setTip((v) => (v + 1) % TIPS.length), 6000);
    return () => { clearInterval(t); clearInterval(s); };
  }, [phase, startedAt]);

  const pickFile = useCallback((f: File | undefined | null) => {
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { toast.error('Use a JPG, PNG or WebP photo.'); return; }
    if (f.size > 10_000_000) { toast.error('The photo must be under 10 MB.'); return; }
    setFile(f);
    setFilePreview(URL.createObjectURL(f));
    setProductId('');
    if (!productName) setProductName(f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').slice(0, 80));
  }, [productName]);

  const shuffle = () => {
    const pool = shown.slice(0, 12);
    if (!pool.length) return;
    const pick = pool[Math.floor(Math.random() * pool.length)]!;
    setAdId(pick.id);
    setDice((d) => d + 1);
    strip.current?.querySelector(`[data-ad="${pick.id}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  };

  const go = async (override?: Partial<{ mode: Mode }>) => {
    if (!ad) return;
    setSubmitting(true);
    const fd = new FormData();
    fd.set('competitorAdId', ad.id);
    fd.set('mode', override?.mode ?? mode);
    fd.set('format', format);
    fd.set('brandName', brand.trim());
    if (product) fd.set('productId', product.id);
    else if (file) { fd.set('photo', file); fd.set('productName', productName.trim()); }
    if (sameOffer) fd.set('sameOffer', 'on');
    if (direction.trim()) fd.set('direction', direction.trim());
    const r = await recreateAd(fd);
    setSubmitting(false);
    if (!r.ok) { toast.error(r.error); return; }
    if (override?.mode) setMode(override.mode);
    setJobId(r.data!.id);
    setStatus(null);
    setStartedAt(Date.now());
    setElapsed(0);
    setComparing(false);
    setPhase('running');
    // On narrow screens the preview sits below the steps: bring it into view.
    preview.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const stageIndex = phase === 'done' ? 4 : Math.max(0, STAGES.findIndex((s) => s.id === (status?.stage ?? 'reading')));
  // Stage gives the floor; time fills in between, so the bar always moves.
  const pct = phase === 'done' ? 100 : Math.min(97, [4, 14, 34, 92][stageIndex]! + (stageIndex === 2 ? Math.min(55, elapsed * 0.6) : Math.min(8, elapsed * 0.3)));

  /* ── Render ── */
  const goal = Math.min(1, week / stats.goal);
  return (
    <div className="flex flex-col gap-6">
      {/* Header + weekly goal */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="grid size-11 place-items-center rounded-xl bg-[#0b1020] text-[22px] text-[var(--lime)] shadow-pop"><G.Remix className="glyph-on" /></span>
          <div>
            <h1 className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em]">Remix Lab</h1>
            <p className="text-[13px] text-ink-2">Pick a competitor’s winning ad, drop in your product, get your version in about a minute.</p>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-2xl bg-surface px-4 py-2.5 shadow-card ring-1 ring-line">
          <span className={cx('grid size-9 place-items-center rounded-full text-[18px]', week > 0 ? 'bg-[var(--lime)]/20 text-orange-500 kx-float' : 'bg-surface-2 text-ink-3')}><G.Flame /></span>
          <div className="min-w-[150px]">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-[12px] font-semibold">Weekly goal</p>
              <p className="num text-[12px] text-ink-2"><b className="text-ink">{Math.min(week, stats.goal)}</b>/{stats.goal} remixes</p>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full bg-[var(--lime)] transition-[width] duration-700" style={{ width: `${goal * 100}%` }} />
            </div>
            <p className="mt-1 text-[10.5px] text-ink-3">{week >= stats.goal ? 'Goal hit. Your ad account thanks you.' : `${stats.goal - week} more to hit the goal · ${stats.total} all time`}</p>
          </div>
        </div>
      </div>

      {ready && blocked && phase === 'setup' && (
        <div className="rounded-xl bg-warning-bg px-4 py-3 text-[13px] text-warning-text ring-1 ring-warning/30"><b>Remixes are paused.</b> {blocked} You can still look around and set one up.</div>
      )}
      {!ready && (
        <div className="rounded-xl bg-warning-bg px-4 py-3 text-[13px] text-warning-text ring-1 ring-warning/30">Image generation is not set up on this server: the platform OpenAI key is missing.</div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_400px]">
        {/* ── Left: the three steps ── */}
        <div className={cx('flex min-w-0 flex-col gap-5 transition-opacity', phase === 'running' && 'pointer-events-none opacity-50')}>
          {/* Step 1 */}
          <section className="rounded-2xl bg-surface p-5 shadow-card ring-1 ring-line">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <StepHead n={1} title="Pick a winner to remix" done={step1} sub={`${winners.length} live ads, strongest first. Score = days running, versions and placements.`} />
              <button type="button" onClick={shuffle} className={btnClass('secondary', 'sm')}>
                <Dices key={dice} className={cx('size-3.5', dice > 0 && 'kx-dice')} />Surprise me
              </button>
            </div>
            {competitorsList.length > 1 && (
              <div className="mt-4 flex flex-wrap gap-1.5">
                {[['all', 'All competitors'] as const, ...competitorsList].map(([id, name]) => (
                  <button key={id} type="button" onClick={() => setFilter(id)} className={cx('rounded-full px-3 py-1 text-[12px] font-medium ring-1 transition', filter === id ? 'bg-[#0b1020] text-white ring-[#0b1020] dark:bg-[var(--lime)] dark:text-[#0b1020]' : 'text-ink-2 ring-line hover:bg-surface-2')}>{name}</button>
                ))}
              </div>
            )}
            <div ref={strip} className="no-scrollbar -mx-5 mt-4 flex snap-x scroll-px-5 gap-3 overflow-x-auto px-5 pb-2 pt-2">
              {shown.map((w, i) => {
                const on = w.id === adId;
                return (
                  <button
                    key={w.id}
                    data-ad={w.id}
                    type="button"
                    onClick={() => setAdId(w.id)}
                    style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }}
                    className={cx('kx-rise group relative w-[176px] shrink-0 snap-start overflow-hidden rounded-xl text-left ring-1 transition-all duration-200', on ? '-translate-y-1 shadow-pop ring-2 ring-[var(--lime)]' : 'ring-line hover:-translate-y-0.5 hover:shadow-pop')}
                  >
                    <div className="relative aspect-square overflow-hidden bg-surface-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={w.media} alt="" loading="lazy" className="size-full object-cover transition-transform duration-500 group-hover:scale-105" onError={(e) => { (e.currentTarget as HTMLImageElement).style.opacity = '0.15'; }} />
                      <span className={cx('absolute left-2 top-2 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide', TIER[w.tier].chip)}>{TIER[w.tier].label}</span>
                      <span className="absolute right-2 top-2"><ScoreRing score={w.score} size={34} /></span>
                      {w.isVideo && <span className="absolute bottom-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold text-white">Video · first frame</span>}
                      {on && <span className="kx-pop absolute bottom-2 right-2 grid size-6 place-items-center rounded-full bg-[var(--lime)] text-[#0b1020]"><Check className="size-3.5" strokeWidth={3} /></span>}
                    </div>
                    <div className="bg-surface p-2.5">
                      <p className="flex items-center gap-1 text-[11px] text-ink-3"><span className="truncate font-medium text-ink-2">{w.competitorName}</span><span>·</span><G.Flame className="size-3 shrink-0 text-orange-500" /><span className="num shrink-0">{w.days}d</span></p>
                      <p className="mt-1 line-clamp-2 min-h-[32px] text-[12px] font-medium leading-snug">{w.hook ? `“${w.hook}”` : w.copy ?? 'No copy on this ad'}</p>
                    </div>
                  </button>
                );
              })}
            </div>
            {ad && (
              <div key={ad.id} className="kx-rise mt-3 grid gap-3 rounded-xl bg-surface-2 p-3.5 ring-1 ring-line xl:grid-cols-[1fr_auto]">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">Why it wins</p>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-ink-2">{ad.whyItWorks ?? 'Not analysed yet. Long-running ads are usually profitable: brands switch losers off fast.'}</p>
                </div>
                <dl className="grid grid-cols-3 gap-3 text-center xl:w-[220px]">
                  <div><dt className="text-[10.5px] text-ink-3">Running</dt><dd className="num text-[16px] font-bold">{ad.days}d</dd></div>
                  <div><dt className="text-[10.5px] text-ink-3">Versions</dt><dd className="num text-[16px] font-bold">{ad.variants}</dd></div>
                  <div><dt className="text-[10.5px] text-ink-3">On</dt><dd className="text-[12px] font-bold leading-6">{ad.platforms.map((p) => PLATFORM[p] ?? p.slice(0, 2)).join(' ') || '—'}</dd></div>
                </dl>
              </div>
            )}
          </section>

          {/* Step 2 */}
          <section className="rounded-2xl bg-surface p-5 shadow-card ring-1 ring-line">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <StepHead n={2} title="Drop in your product" done={step2} sub="Its real photo goes into the ad, so the pack is exactly yours." />
              {products.length > 12 && (
                <label className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search products" className={cx(inputClass, 'h-8 w-48 pl-8 text-[12.5px]')} />
                </label>
              )}
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-4 xl:grid-cols-6">
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInput.current?.click()}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileInput.current?.click(); }}
                onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => { e.preventDefault(); setDrag(false); pickFile(e.dataTransfer.files?.[0]); }}
                className={cx('relative flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border-2 border-dashed text-center transition-all', drag ? 'scale-[1.03] border-[var(--lime)] bg-[var(--lime)]/10' : uploading && file ? 'border-[var(--lime)]' : 'border-line hover:border-ink-3 hover:bg-surface-2')}
              >
                {filePreview ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={filePreview} alt="" className="absolute inset-0 size-full object-cover" />
                    {uploading && <span className="kx-pop absolute bottom-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-[var(--lime)] text-[#0b1020]"><Check className="size-3" strokeWidth={3} /></span>}
                  </>
                ) : (
                  <>
                    <ImagePlus className="size-5 text-ink-3" />
                    <span className="px-2 text-[11px] font-medium leading-tight text-ink-2">Drop a photo<br /><span className="text-ink-3">or click</span></span>
                  </>
                )}
                <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => pickFile(e.target.files?.[0])} />
              </div>
              {productsShown.slice(0, 23).map((p) => {
                const on = p.id === productId;
                return (
                  <button key={p.id} type="button" onClick={() => setProductId(p.id)} className={cx('group relative overflow-hidden rounded-xl text-left ring-1 transition-all', on ? 'ring-2 ring-[var(--lime)]' : 'ring-line hover:ring-ink-3')} title={p.title}>
                    <div className="aspect-square bg-surface-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {p.image ? <img src={p.image} alt="" loading="lazy" className="size-full object-cover transition-transform group-hover:scale-105" /> : <span className="grid size-full place-items-center text-[11px] text-ink-3">No photo</span>}
                    </div>
                    <p className="truncate px-2 py-1.5 text-[11px] font-medium">{p.title}</p>
                    {on && <span className="kx-pop absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-[var(--lime)] text-[#0b1020]"><Check className="size-3" strokeWidth={3} /></span>}
                  </button>
                );
              })}
            </div>
            {!products.length && !file && <p className="mt-3 text-[12px] text-ink-3">No Shopify products synced yet, so drop in a clean pack shot of the product you want in the ad.</p>}
            {uploading && file && (
              <label className="kx-rise mt-3 flex flex-col gap-1.5">
                <span className="text-[12px] font-medium">What is it called?</span>
                <input value={productName} onChange={(e) => setProductName(e.target.value)} maxLength={120} placeholder="e.g. Vitamin C Face Serum 30ml" className={inputClass} />
              </label>
            )}
          </section>

          {/* Step 3 */}
          <section className="rounded-2xl bg-surface p-5 shadow-card ring-1 ring-line">
            <StepHead n={3} title="Style it" done={step3} sub="How close to stay to their ad, and where it will run." />
            <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
              {([
                ['close', 'Close copy', 'Same layout, scene, colours and text style. Your product and brand swapped in.'],
                ['fresh', 'Fresh take', 'Same winning idea, brand-new design in your look.'],
              ] as const).map(([id, label, hint]) => (
                <button key={id} type="button" onClick={() => setMode(id)} className={cx('flex items-center gap-3 rounded-xl p-3 text-left ring-1 transition-all', mode === id ? 'bg-surface-2 ring-2 ring-[var(--lime)]' : 'ring-line hover:bg-surface-2')}>
                  <span className="relative h-12 w-16 shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {ad && <img src={ad.media} alt="" className="absolute left-0 top-0 size-10 rounded-md object-cover opacity-70 ring-1 ring-line" />}
                    <span className={cx('absolute bottom-0 right-0 grid size-10 place-items-center rounded-md ring-2 ring-surface', id === 'close' ? 'bg-[#0b1020] text-[var(--lime)]' : 'bg-[var(--lime)] text-[#0b1020]')}>
                      {id === 'close' ? <Copy className="size-4" /> : <Sparkles className="size-4" />}
                    </span>
                  </span>
                  <span><span className="block text-[13px] font-semibold">{label}</span><span className="block text-[11.5px] leading-snug text-ink-3">{hint}</span></span>
                </button>
              ))}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 xl:grid-cols-4">
              {FORMATS.map((f) => (
                <button key={f.id} type="button" onClick={() => setFormat(f.id)} className={cx('flex items-center gap-2.5 rounded-xl p-2.5 ring-1 transition-all', format === f.id ? 'bg-surface-2 ring-2 ring-[var(--lime)]' : 'ring-line hover:bg-surface-2')}>
                  <span className="grid size-10 place-items-center"><span className={cx('rounded-[4px] border-2 transition-colors', f.box, format === f.id ? 'border-[var(--lime)] bg-[var(--lime)]/20' : 'border-ink-3')} /></span>
                  <span className="text-left"><span className="block text-[12.5px] font-semibold">{f.label}</span><span className="block text-[10.5px] text-ink-3">{f.sub}</span></span>
                </button>
              ))}
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-medium">Brand name on the ad</span>
                <input value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={80} placeholder="e.g. Glow Botanics" className={inputClass} />
              </label>
              {ad?.offer ? (
                <button type="button" onClick={() => setSameOffer((v) => !v)} className={cx('flex items-center gap-3 self-end rounded-xl p-2.5 text-left ring-1 transition-all', sameOffer ? 'bg-[var(--lime)]/12 ring-2 ring-[var(--lime)]' : 'ring-line hover:bg-surface-2')}>
                  <span className={cx('relative h-5 w-9 shrink-0 rounded-full transition-colors', sameOffer ? 'bg-[var(--lime)]' : 'bg-surface-sunken ring-1 ring-line')}>
                    <span className={cx('absolute top-0.5 size-4 rounded-full bg-white shadow transition-all', sameOffer ? 'left-[18px]' : 'left-0.5')} />
                  </span>
                  <span className="min-w-0 text-[12px] leading-snug"><span className="block font-semibold">We run “{ad.offer}” too</span><span className="block text-ink-3">Off: the ad shows no offer. Codes never copy.</span></span>
                </button>
              ) : <div />}
            </div>
            {showDirection ? (
              <label className="kx-rise mt-3 flex flex-col gap-1.5">
                <span className="text-[12px] font-medium">Direction (your offer, tone, anything)</span>
                <textarea value={direction} onChange={(e) => setDirection(e.target.value)} rows={2} maxLength={500} placeholder="e.g. Flat 20% off this week. Make it feel festive." className={inputClass} />
              </label>
            ) : (
              <button type="button" onClick={() => setShowDirection(true)} className="mt-3 text-[12px] font-medium text-ink-2 underline-offset-4 hover:text-ink hover:underline">+ Add direction</button>
            )}
          </section>

          {/* Go */}
          <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#0b1020] p-3 pl-5 text-white shadow-pop">
            <p className="text-[12.5px] text-white/70">
              {!step1 ? 'Pick a winning ad' : !step2 ? 'Pick or drop in your product' : !step3 ? 'Add your brand name' : <><b className="text-white">{mode === 'close' ? 'Close copy' : 'Fresh take'}</b> · {FORMATS.find((f) => f.id === format)!.label} · about a minute and a half</>}
            </p>
            <button type="button" disabled={!canGo} onClick={() => go()} className={cx('flex items-center gap-2 rounded-xl px-5 py-2.5 text-[14px] font-bold transition-all', canGo ? 'kx-glow bg-[var(--lime)] text-[#0b1020] hover:scale-[1.03] active:scale-[0.98]' : 'cursor-not-allowed bg-white/10 text-white/40')}>
              {submitting ? <Loader2 className="size-4 animate-spin" /> : <Wand2 className="size-4" />}Remix it
            </button>
          </div>
        </div>

        {/* ── Right: live preview ── */}
        <aside ref={preview} className="mx-auto w-full max-w-[400px] scroll-mt-20 lg:sticky lg:top-[calc(var(--topbar-h)+16px)] lg:mx-0 lg:max-w-none lg:self-start">
          <div className="relative rounded-[28px] bg-[#0b1020] p-4 shadow-pop">
            {celebrate && <Confetti />}
            <div className="mb-3 flex items-center justify-between px-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">
                {phase === 'setup' ? 'Their ad, as it runs' : phase === 'running' ? 'Making yours' : phase === 'done' ? (comparing ? 'Theirs ↔ yours' : 'Your remix') : 'Something went wrong'}
              </p>
              {phase === 'running' && <p className="num text-[11px] font-semibold text-[var(--lime)]">{elapsed}s</p>}
              {phase === 'done' && status?.url && ad && (
                <button type="button" onClick={() => setComparing((v) => !v)} className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/20">{comparing ? 'Just mine' : 'Compare'}</button>
              )}
            </div>

            <PostFrame
              brand={phase === 'setup' ? (ad?.competitorName ?? '') : brand}
              format={phase === 'setup' ? 'square' : format}
              cta={phase === 'setup' ? undefined : status?.cta}
              caption={
                phase === 'setup' ? <span className="line-clamp-3 text-[#475069]">{ad?.copy ?? ad?.hook ?? ''}</span>
                  : status?.primaryText ? <Typewriter text={status.primaryText} />
                    : <span className="flex flex-col gap-1.5"><span className="kx-shimmer h-2.5 w-4/5 rounded bg-[#e6e8ee]" /><span className="kx-shimmer h-2.5 w-3/5 rounded bg-[#e6e8ee]" /></span>
              }
            >
              {phase === 'setup' && ad && (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img key={ad.id} src={ad.media} alt="" className="kx-pop size-full object-cover" />
                  {(product?.image || filePreview) && (
                    <span className="kx-float absolute bottom-3 right-3 flex items-center gap-1.5 rounded-xl bg-white/95 p-1.5 pr-2.5 shadow-pop">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={product?.image ?? filePreview!} alt="" className="size-9 rounded-lg object-cover" />
                      <span className="text-[10.5px] font-semibold leading-tight">Your product<br /><span className="text-[#6b7490]">goes in here</span></span>
                    </span>
                  )}
                </>
              )}
              {phase === 'running' && (
                <>
                  {status?.preview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={status.preview} src={status.preview} alt="" className="kx-pop size-full object-cover blur-[3px] transition-all duration-700" />
                  ) : ad ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={ad.media} alt="" className={cx('size-full object-cover transition-all duration-1000', stageIndex === 0 ? 'opacity-80 saturate-50' : 'scale-105 opacity-25 blur-md')} />
                      {stageIndex === 0 && <span className="kx-scan" />}
                      {stageIndex > 0 && <span className="kx-shimmer absolute inset-0" />}
                    </>
                  ) : null}
                  {status?.headline && !status.preview && (
                    <span className="kx-pop absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-xl bg-white/90 px-3 py-2 text-center text-[15px] font-bold leading-snug shadow-pop">{status.headline}</span>
                  )}
                </>
              )}
              {phase === 'done' && status?.url && (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={status.url} alt="Your remixed ad" className="kx-reveal absolute inset-0 size-full object-cover" />
                  {comparing && ad && (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={ad.media} alt="Their ad" className="absolute inset-0 size-full object-cover" style={{ clipPath: `inset(0 ${100 - compare}% 0 0)` }} />
                      <span className="pointer-events-none absolute inset-y-0 w-0.5 bg-[var(--lime)] shadow-[0_0_12px_var(--hit-glow)]" style={{ left: `${compare}%` }} />
                      <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-bold text-white">THEIRS</span>
                      <span className="pointer-events-none absolute right-2 top-2 rounded bg-[var(--lime)] px-1.5 py-0.5 text-[10px] font-bold text-[#0b1020]">YOURS</span>
                      <input type="range" min={0} max={100} value={compare} onChange={(e) => setCompare(Number(e.target.value))} aria-label="Compare theirs and yours" className="absolute inset-0 size-full cursor-ew-resize opacity-0" />
                    </>
                  )}
                </>
              )}
              {phase === 'failed' && (
                <div className="grid size-full place-items-center p-6 text-center">
                  <div><X className="mx-auto size-6 text-danger" /><p className="mt-2 text-[12.5px] text-[#475069]">{status?.error ?? 'The remix failed.'}</p></div>
                </div>
              )}
            </PostFrame>

            {phase === 'running' && (
              <div className="mt-4 px-1">
                <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-[var(--lime)] shadow-[0_0_10px_var(--hit-glow)] transition-[width] duration-700" style={{ width: `${pct}%` }} />
                </div>
                <ol className="mt-3 grid gap-1.5">
                  {STAGES.map((s, i) => {
                    const state = i < stageIndex ? 'done' : i === stageIndex ? 'now' : 'next';
                    return (
                      <li key={s.id} className={cx('flex items-center gap-2.5 text-[12.5px] transition-colors', state === 'next' ? 'text-white/35' : 'text-white')}>
                        <span className={cx('grid size-5 place-items-center rounded-full', state === 'done' ? 'kx-pop bg-[var(--lime)] text-[#0b1020]' : state === 'now' ? 'bg-white/10 text-[var(--lime)]' : 'bg-white/5')}>
                          {state === 'done' ? <Check className="size-3" strokeWidth={3} /> : state === 'now' ? <Loader2 className="size-3 animate-spin" /> : <s.icon className="size-3" />}
                        </span>
                        {s.label}
                      </li>
                    );
                  })}
                </ol>
                <p key={tip} className="kx-rise mt-4 rounded-xl bg-white/5 px-3 py-2.5 text-[11.5px] leading-relaxed text-white/70"><span className="font-semibold text-[var(--lime)]">Tip · </span>{TIPS[tip]}</p>
              </div>
            )}

            {phase === 'done' && status?.url && (
              <div className="kx-rise mt-4 grid gap-2">
                <div className="grid grid-cols-2 gap-2">
                  <a href={status.url} download={`remix-${jobId}.jpg`} className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--lime)] py-2.5 text-[13px] font-bold text-[#0b1020] hover:brightness-105"><Download className="size-4" />Download</a>
                  <button type="button" onClick={async () => { await navigator.clipboard.writeText([status.headline, status.primaryText].filter(Boolean).join('\n\n')); toast('Caption copied'); }} className="flex items-center justify-center gap-1.5 rounded-xl bg-white/10 py-2.5 text-[13px] font-semibold text-white hover:bg-white/15"><Copy className="size-4" />Copy caption</button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" disabled={submitting} onClick={() => go()} className="flex items-center justify-center gap-1.5 rounded-xl bg-white/10 py-2.5 text-[12.5px] font-semibold text-white hover:bg-white/15">{submitting ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}Another version</button>
                  <button type="button" disabled={submitting} onClick={() => go({ mode: mode === 'close' ? 'fresh' : 'close' })} className="flex items-center justify-center gap-1.5 rounded-xl bg-white/10 py-2.5 text-[12.5px] font-semibold text-white hover:bg-white/15"><Sparkles className="size-3.5" />Try {mode === 'close' ? 'fresh take' : 'close copy'}</button>
                </div>
                <button type="button" onClick={() => { setPhase('setup'); setStatus(null); setComparing(false); }} className="py-1.5 text-[12px] font-medium text-white/60 hover:text-white">Remix a different ad</button>
              </div>
            )}
            {phase === 'failed' && (
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button type="button" disabled={submitting} onClick={() => go()} className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--lime)] py-2.5 text-[13px] font-bold text-[#0b1020]"><RefreshCw className="size-4" />Try again</button>
                <button type="button" onClick={() => { setPhase('setup'); setStatus(null); }} className="rounded-xl bg-white/10 py-2.5 text-[13px] font-semibold text-white hover:bg-white/15">Change setup</button>
              </div>
            )}
          </div>

          {recent.length > 0 && (
            <div className="mt-4 rounded-2xl bg-surface p-4 shadow-card ring-1 ring-line">
              <div className="flex items-center justify-between">
                <p className="text-[13px] font-semibold">Your remixes</p>
                <Link href="/app/studio?kind=image" className="text-[12px] font-medium text-ink-2 hover:text-ink">All in Studio →</Link>
              </div>
              <div className="mt-3 grid grid-cols-4 gap-2">
                {recent.map((r) => (
                  <a key={r.id} href={r.url} target="_blank" rel="noreferrer" title={r.productTitle} className="group overflow-hidden rounded-lg ring-1 ring-line">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={r.url} alt="" loading="lazy" className="aspect-square size-full object-cover transition-transform group-hover:scale-110" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
