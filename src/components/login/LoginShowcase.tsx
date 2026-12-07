'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { IntegrationLogo } from '@/components/brand/IntegrationLogo';
import { cx } from '@/components/ui/kit';

/**
 * The right half of the sign-in page: what Kartos does, as four short
 * animated scenes. They are illustrations of the product, so they carry no
 * numbers, stores or shoppers that could be mistaken for real results.
 */
const SCENES = [
  { id: 'remix', label: 'Remix', icon: G.Remix, title: 'Their winning ads, remade as yours.', body: 'See which competitor ads have run for months, then remake any of them with your product in about a minute.' },
  { id: 'radar', label: 'Competitors', icon: G.Radar, title: 'Every move your competitors make.', body: 'Their Meta ads, prices, sales and launches, read daily from the Ad Library and their own store.' },
  { id: 'carts', label: 'Cart recovery', icon: G.Cart, title: 'Abandoned carts, won back on WhatsApp.', body: 'Shopify and GoKwik checkouts land in one place, and the right nudge goes out at the right time.' },
  { id: 'cod', label: 'COD & RTO', icon: G.Cod, title: 'Fewer cash orders coming back.', body: 'Every COD order is scored for risk, confirmed on WhatsApp and checked before it ships.' },
] as const;
const DURATION = 5200;

function RemixScene() {
  return (
    <div className="relative flex h-full items-center justify-center gap-5">
      <div className="relative w-[46%] overflow-hidden rounded-2xl bg-white/[0.04] p-3 ring-1 ring-white/10">
        <div className="relative aspect-square overflow-hidden rounded-xl bg-gradient-to-br from-[#3b2a4f] via-[#2a2140] to-[#1a1730]">
          <span className="absolute left-2 top-2 rounded-md bg-[var(--lime)] px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-[#0b1020] shadow-[0_0_16px_var(--hit-glow)]">Legendary</span>
          <div className="absolute inset-x-5 top-10 space-y-1.5">
            <div className="h-2.5 w-3/4 rounded bg-white/35" />
            <div className="h-2.5 w-1/2 rounded bg-white/20" />
          </div>
          <div className="absolute bottom-4 right-6 h-20 w-10 rounded-[10px] bg-gradient-to-b from-white/30 to-white/10" />
          <div className="absolute bottom-4 left-5 rounded-lg bg-white/15 px-2 py-1 text-[9px] font-bold text-white/70">BUY 1 GET 1</div>
          <span className="kx-scan" />
        </div>
        <p className="mt-2.5 flex items-center gap-1.5 text-[11px] text-white/55"><G.Flame className="size-3 text-orange-400" />Their ad · running for months</p>
      </div>
      <div className="grid size-10 shrink-0 place-items-center rounded-full bg-[var(--lime)] text-[#0b1020] shadow-[0_0_24px_var(--hit-glow)] kx-float"><G.Remix className="size-5" /></div>
      <div className="relative w-[46%] overflow-hidden rounded-2xl bg-white p-3 shadow-pop">
        <div className="kx-reveal relative aspect-square overflow-hidden rounded-xl bg-gradient-to-br from-[#eaf8c8] via-[#f4fbe4] to-white">
          <div className="absolute inset-x-5 top-10 space-y-1.5">
            <div className="h-2.5 w-3/4 rounded bg-[#0b1020]/80" />
            <div className="h-2.5 w-1/2 rounded bg-[#0b1020]/35" />
          </div>
          <div className="absolute bottom-4 right-6 h-20 w-10 rounded-[10px] bg-gradient-to-b from-[#0b1020] to-[#2a3350] shadow-lg">
            <span className="absolute inset-x-1.5 top-6 h-5 rounded-sm bg-[var(--lime)]" />
          </div>
          <div className="absolute bottom-4 left-5 rounded-lg bg-[#0b1020] px-2 py-1 text-[9px] font-bold text-[var(--lime)]">YOUR OFFER</div>
        </div>
        <p className="mt-2.5 flex items-center gap-1.5 text-[11px] font-medium text-[#475069]"><Check className="size-3 text-[#4d7c0f]" strokeWidth={3} />Your product, your brand</p>
      </div>
    </div>
  );
}

function RadarScene() {
  const blips = [
    { x: '68%', y: '26%', label: 'New ad', d: 300 },
    { x: '24%', y: '38%', label: 'Price cut', d: 1100 },
    { x: '72%', y: '70%', label: 'Sale started', d: 1900 },
    { x: '30%', y: '74%', label: 'New launch', d: 2700 },
  ];
  return (
    <div className="relative mx-auto aspect-square h-full max-h-[300px]">
      {[100, 72, 44].map((s) => <span key={s} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-1 ring-white/10" style={{ width: `${s}%`, height: `${s}%` }} />)}
      <span className="absolute inset-0 rounded-full" style={{ background: 'conic-gradient(from 0deg, transparent 0deg, rgba(198,244,50,0.28) 50deg, transparent 52deg)', animation: 'kx-spin 3.2s linear infinite' }} />
      <span className="absolute left-1/2 top-1/2 grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-[var(--lime)] text-[#0b1020] shadow-[0_0_24px_var(--hit-glow)]"><G.Radar className="size-5" /></span>
      {blips.map((b) => (
        <span key={b.label} className="kx-pop absolute -translate-x-1/2 -translate-y-1/2" style={{ left: b.x, top: b.y, animationDelay: `${b.d}ms` }}>
          <span className="flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0b1020] shadow-pop">
            <span className="size-1.5 rounded-full bg-[var(--lime)] ring-2 ring-[#0b1020]/10" />{b.label}
          </span>
        </span>
      ))}
    </div>
  );
}

function CartsScene() {
  return (
    <div className="relative flex h-full items-center justify-center gap-6">
      <div className="flex flex-col gap-3">
        {(['shopify', 'gokwik'] as const).map((id, i) => (
          <div key={id} className="kx-pop flex items-center gap-2.5 rounded-xl bg-white/[0.05] px-3 py-2.5 ring-1 ring-white/10" style={{ animationDelay: `${i * 220}ms` }}>
            <IntegrationLogo id={id} size={26} />
            <div className="leading-tight">
              <p className="text-[11.5px] font-semibold text-white">{id === 'shopify' ? 'Shopify checkout' : 'GoKwik checkout'}</p>
              <p className="text-[10.5px] text-white/50">Left at payment</p>
            </div>
          </div>
        ))}
      </div>
      <ArrowRight className="size-5 shrink-0 text-[var(--lime)] kx-float" />
      <div className="w-[230px] overflow-hidden rounded-2xl bg-[#e9e4dc] shadow-pop">
        <div className="flex items-center gap-2 bg-[#075e54] px-3 py-2 text-white">
          <span className="grid size-6 place-items-center rounded-full bg-white/20 text-[10px] font-bold">Y</span>
          <span className="text-[11.5px] font-semibold">Your brand</span>
        </div>
        <div className="space-y-2 p-3">
          <div className="kx-pop max-w-[88%] rounded-lg rounded-tl-none bg-white px-2.5 py-2 text-[11px] leading-snug text-[#111] shadow-sm" style={{ animationDelay: '500ms' }}>
            You left something in your cart. It’s saved for you.
            <span className="mt-1.5 block rounded-md bg-[#f0f2f5] py-1 text-center text-[10.5px] font-semibold text-[#075e54]">Complete my order</span>
          </div>
          <div className="kx-pop ml-auto w-fit rounded-lg rounded-tr-none bg-[#d9fdd3] px-2.5 py-1.5 text-[11px] text-[#111] shadow-sm" style={{ animationDelay: '1500ms' }}>Done, thanks!</div>
          <span className="kx-pop flex w-fit items-center gap-1 rounded-full bg-[#0b1020] px-2 py-0.5 text-[10px] font-semibold text-[var(--lime)]" style={{ animationDelay: '2300ms' }}><Check className="size-3" strokeWidth={3} />Recovered</span>
        </div>
      </div>
    </div>
  );
}

function CodScene() {
  const checks = ['Risk scored', 'Confirmed on WhatsApp', 'Pincode checked'];
  return (
    <div className="relative flex h-full items-center justify-center gap-6">
      <div className="w-[230px] rounded-2xl bg-white p-4 text-[#0b1020] shadow-pop">
        <div className="flex items-center justify-between">
          <p className="text-[12px] font-semibold">Cash on delivery order</p>
          <IntegrationLogo id="shiprocket" size={22} />
        </div>
        <div className="relative mx-auto mt-4 h-[66px] w-[132px] overflow-hidden">
          <span className="absolute inset-0 rounded-t-full" style={{ background: 'conic-gradient(from 270deg at 50% 100%, #16a34a 0deg, #84cc16 60deg, #f59e0b 120deg, #e5484d 180deg, transparent 180deg)' }} />
          <span className="absolute inset-x-[14px] bottom-0 top-[14px] rounded-t-full bg-white" />
          <span className="absolute bottom-0 left-1/2 h-[54px] w-[3px] origin-bottom rounded-full bg-[#0b1020]" style={{ animation: 'kx-needle 2.6s var(--ease) infinite alternate' }} />
          <span className="absolute -bottom-1.5 left-1/2 size-3 -translate-x-1/2 rounded-full bg-[#0b1020]" />
        </div>
        <p className="mt-2 text-center text-[11px] font-semibold text-[#15803d]">Low risk · ships today</p>
      </div>
      <ul className="flex flex-col gap-2">
        {checks.map((c, i) => (
          <li key={c} className="kx-pop flex items-center gap-2 rounded-full bg-white/[0.06] py-1.5 pl-1.5 pr-3 text-[11.5px] font-medium text-white ring-1 ring-white/10" style={{ animationDelay: `${400 + i * 500}ms` }}>
            <span className="grid size-5 place-items-center rounded-full bg-[var(--lime)] text-[#0b1020]"><Check className="size-3" strokeWidth={3} /></span>{c}
          </li>
        ))}
      </ul>
    </div>
  );
}

const RENDER = { remix: RemixScene, radar: RadarScene, carts: CartsScene, cod: CodScene };

export function LoginShowcase() {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const t = setTimeout(() => setI((v) => (v + 1) % SCENES.length), DURATION);
    return () => clearTimeout(t);
  }, [i, paused]);
  const s = SCENES[i]!;
  const Scene = RENDER[s.id];

  return (
    <div className="w-full max-w-[560px] text-white" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="flex flex-wrap gap-1.5">
        {SCENES.map((x, k) => (
          <button
            key={x.id}
            type="button"
            onClick={() => setI(k)}
            className={cx('relative flex items-center gap-1.5 overflow-hidden rounded-full px-3 py-1.5 text-[12px] font-semibold ring-1 transition-colors', k === i ? 'bg-white/10 text-white ring-white/20' : 'text-white/45 ring-white/10 hover:text-white/80')}
          >
            <x.icon className={cx('size-3.5', k === i && 'glyph-on')} />{x.label}
            {k === i && !paused && <span key={i} className="absolute inset-x-0 bottom-0 h-[2px] origin-left bg-[var(--lime)]" style={{ animation: `kx-progress ${DURATION}ms linear both` }} />}
          </button>
        ))}
      </div>

      <div key={s.id} className="kx-rise mt-8">
        <div className="min-h-[156px]">
          <h2 className="font-display text-[34px] font-bold leading-[1.05] tracking-[-0.035em]">{s.title}</h2>
          <p className="mt-3 max-w-[460px] text-[14.5px] leading-relaxed text-white/60">{s.body}</p>
        </div>
        <div className="mt-4 h-[300px]"><Scene /></div>
      </div>

      <div className="mt-10 flex items-center gap-4 border-t border-white/10 pt-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">Works with</p>
        <div className="flex items-center gap-2">
          {(['shopify', 'gokwik', 'shiprocket', 'meta', 'zaptick'] as const).map((id) => <IntegrationLogo key={id} id={id} size={26} />)}
        </div>
      </div>
    </div>
  );
}
