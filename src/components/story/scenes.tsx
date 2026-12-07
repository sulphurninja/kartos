/**
 * The seven scenes of the login story: one shopper (Priya) through the whole
 * funnel, plus the agent's reasoning and the behavioural lever it pulled.
 * Visuals are hand-drawn miniatures of the real surfaces, animated with the
 * .s-* classes in globals.css (they restart because each scene remounts).
 */

import type { NoteSpec } from './Hand';

export interface Scene {
  stage: string;
  surface: string;
  /** Plain words, then the highlighted words. */
  title: [string, string];
  thought: string;
  principle: string;
  why: string;
  /** Big stamped figure, and the small line under it. */
  result: [string, string];
  /** The handwritten margin note pointing at the key moment. */
  note: NoteSpec;
  /** Revenue this scene adds to the live counter. */
  gain?: number;
  Visual: () => React.ReactElement;
}

const d = (ms: number) => ({ animationDelay: `${ms}ms` });

/* ── 1 · Create ─────────────────────────────────────────────── */
function CreateVisual() {
  const ads = [
    { hook: 'Day 1 vs Day 14', bg: 'linear-gradient(165deg,#fed7aa,#ea580c)', ctr: 2.9, win: true },
    { hook: 'POV: glass skin', bg: 'linear-gradient(165deg,#bbf7d0,#059669)', ctr: 1.6 },
    { hook: 'Derm reacts', bg: 'linear-gradient(165deg,#ddd6fe,#6d28d9)', ctr: 1.1 },
    { hook: '3 drops a day', bg: 'linear-gradient(165deg,#bae6fd,#0369a1)', ctr: 0.8 },
  ];
  return (
    <div className="flex h-full gap-2.5">
      {ads.map((a, k) => (
        <div key={a.hook} className={`flex flex-1 flex-col gap-1.5 s-pop ${a.win ? '' : 's-dim'}`} style={d(120 + k * 110)}>
          <div className={`relative flex-1 overflow-hidden rounded-lg ${a.win ? 's-win' : ''}`} style={{ background: a.bg }}>
            <p className="absolute inset-x-1.5 top-1.5 text-[9.5px] font-bold leading-tight text-white drop-shadow">{a.hook}</p>
            <span className="absolute bottom-3 left-1/2 h-12 w-6 -translate-x-1/2 rounded-md bg-white/90 shadow-lg" />
            <span className="absolute bottom-[60px] left-1/2 h-2.5 w-3 -translate-x-1/2 rounded-sm bg-white/90" />
            {a.win && (
              <span className="s-pop absolute right-1.5 top-[30px] rounded-full bg-black/55 px-1.5 py-0.5 text-[8.5px] font-semibold text-white" style={d(1500)}>
                Winner
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-1 flex-1 overflow-hidden rounded-full bg-current/10">
              <span className="s-bar block h-full rounded-full" style={{ ['--to' as string]: `${(a.ctr / 3) * 100}%`, background: a.win ? 'var(--hit)' : 'color-mix(in oklab, currentColor 35%, transparent)', ...d(500 + k * 80) }} />
            </span>
            <span className={`num text-[9.5px] ${a.win ? 'font-semibold text-hit' : 'opacity-50'}`}>{a.ctr}%</span>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── 2 · Target ─────────────────────────────────────────────── */
function TargetVisual() {
  // A 34 x 5 audience field; roughly one in seven lights up as a lookalike.
  const COLS = 34;
  const lit = new Set(Array.from({ length: COLS * 5 }, (_, k) => k).filter((k) => (k * 47 + 11) % 7 === 0));
  return (
    <div className="flex h-full flex-col gap-3">
      {[
        { name: 'Broad · women 18-45', roas: '1.4x', from: '72%', to: '18%', hit: false },
        { name: 'Lookalike · your Champions', roas: '3.4x', from: '20%', to: '84%', hit: true },
      ].map((r, k) => (
        <div key={r.name} className="s-pop" style={d(100 + k * 120)}>
          <div className="mb-1 flex justify-between text-[10.5px]">
            <span className={r.hit ? 'font-semibold' : 'opacity-55'}>{r.name}</span>
            <span className={`num ${r.hit ? 'font-semibold text-hit' : 'opacity-55'}`}>ROAS {r.roas}</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-current/10">
            <span
              className="s-bar-move block h-full rounded-full"
              style={{ ['--from' as string]: r.from, ['--to' as string]: r.to, background: r.hit ? 'var(--hit)' : 'color-mix(in oklab, currentColor 30%, transparent)', ...d(700) }}
            />
          </div>
        </div>
      ))}
      <div className="mt-1 flex flex-1 flex-col justify-end">
        <div className="grid justify-between gap-y-[6px]" style={{ gridTemplateColumns: `repeat(${COLS}, 7px)` }}>
          {Array.from({ length: COLS * 5 }, (_, k) => (
            <span
              key={k}
              className={`size-[7px] rounded-full ${lit.has(k) ? 's-dot' : 'bg-current/10'}`}
              style={lit.has(k) ? d(900 + ((k * 37) % 1000)) : undefined}
            />
          ))}
        </div>
        <p className="mt-2 text-[10px] opacity-55">
          <span className="font-semibold text-hit opacity-100">1.2M people</span> who look like your best buyers
        </p>
      </div>
    </div>
  );
}

/* ── 3 · Engage ────────────────────────────────────────────── */
function EngageVisual() {
  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex items-center gap-2 border-b border-current/10 pb-2 s-pop" style={d(60)}>
        <span className="grid size-7 place-items-center rounded-full bg-[#25d366] text-[10px] font-bold text-white">GB</span>
        <div className="leading-tight">
          <p className="text-[11.5px] font-semibold">Glow Botanics</p>
          <p className="text-[9.5px] opacity-50">Left at payment · 4 min ago</p>
        </div>
      </div>
      <div className="max-w-[78%] overflow-hidden rounded-xl rounded-tl-sm bg-current/[0.06] s-pop" style={d(300)}>
        <div className="flex gap-2 p-2">
          <span className="size-10 shrink-0 rounded-md" style={{ background: 'linear-gradient(165deg,#fed7aa,#ea580c)' }} />
          <p className="text-[11px] leading-snug">
            Priya, your serum is <b>reserved for 2 hours</b>. UPI failed? Pay on delivery works too.
          </p>
        </div>
        <p className="border-t border-current/10 py-1.5 text-center text-[11px] font-semibold text-[#128c7e]">Complete my order</p>
      </div>
      {/* She types, then replies: both occupy the same slot. */}
      <div className="relative ml-auto h-8 w-[140px]">
        <div className="absolute right-0 top-0 flex items-center gap-1 rounded-full bg-current/[0.06] px-2.5 py-2 s-typing-show" style={d(1300)}>
          {[0, 1, 2].map((k) => <span key={k} className="size-1.5 rounded-full bg-current/40 s-bounce" style={d(k * 140)} />)}
        </div>
        <p className="absolute right-0 top-0 whitespace-nowrap rounded-xl rounded-tr-sm bg-[#d9fdd3] px-3 py-1.5 text-[11px] font-medium text-[#0b2e13] s-pop" style={d(2300)}>
          Done, ordered! <span className="text-[#53bdeb]">✓✓</span>
        </p>
      </div>
      <p className="mt-auto self-center rounded-full bg-hit/15 px-3 py-1 text-[10.5px] font-semibold text-hit s-pop" style={d(2800)}>
        Order #4821 · ₹1,400 · no discount given
      </p>
    </div>
  );
}

/* ── 4 · Retain ─────────────────────────────────────────────── */
function RetainVisual() {
  return (
    <div className="flex h-full gap-4">
      <div className="flex w-[84px] flex-col items-center justify-end gap-2 s-pop" style={d(80)}>
        {/* The bottle drains over the 25 days. */}
        <div className="relative h-[150px] w-[54px]">
          <span className="absolute left-1/2 top-0 h-4 w-5 -translate-x-1/2 rounded-t-md bg-current/25" />
          <div className="absolute inset-x-0 bottom-0 top-4 overflow-hidden rounded-xl ring-[1.5px] ring-current/25">
            <span className="s-drain absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#ea580c] to-[#fdba74]" style={d(300)} />
          </div>
        </div>
        <p className="num text-[10px] opacity-60"><b>~2 days</b> left</p>
      </div>
      <div className="flex flex-1 flex-col gap-3">
        <div className="s-pop" style={d(160)}>
          <div className="relative mt-2 h-1.5 rounded-full bg-current/10">
            <span className="s-bar block h-full rounded-full bg-hit" style={{ ['--to' as string]: '100%', ...d(300), animationDuration: '1800ms' }} />
            <span className="absolute -top-[3px] left-0 size-3 rounded-full bg-current/40 ring-2 ring-[var(--panel-win-bg)]" />
            <span className="s-pop absolute -top-[5px] right-0 size-4 rounded-full bg-hit ring-2 ring-[var(--panel-win-bg)]" style={d(2000)} />
          </div>
          <div className="mt-1.5 flex justify-between text-[9.5px] opacity-55"><span>Day 0 · ordered</span><span>Day 24 · running low</span></div>
        </div>
        <div className="max-w-[88%] rounded-xl rounded-tl-sm bg-current/[0.06] p-2.5 s-pop" style={d(2200)}>
          <p className="text-[11px] leading-snug">Running low on your serum? Same one, delivered tomorrow.</p>
          <span className="mt-2 inline-block rounded-full bg-[#25d366] px-3 py-1 text-[10.5px] font-semibold text-white">Reorder in 1 tap</span>
        </div>
        <p className="mt-auto rounded-full bg-hit/15 px-3 py-1 text-center text-[10.5px] font-semibold text-hit s-pop" style={d(2900)}>
          Repeat order · ₹1,249
        </p>
      </div>
    </div>
  );
}

/* ── 5 · Intel ──────────────────────────────────────────────── */
function IntelVisual() {
  return (
    <div className="flex h-full flex-col gap-3">
      <div className="relative h-[92px] shrink-0 s-pop" style={d(80)}>
        <svg viewBox="0 0 300 92" className="h-full w-full overflow-visible" preserveAspectRatio="none">
          {[22, 46, 70].map((y) => <line key={y} x1="0" x2="300" y1={y} y2={y} stroke="currentColor" strokeOpacity="0.07" />)}
          <path className="s-draw" style={d(250)} pathLength={1} d="M0 26 L300 26" fill="none" stroke="var(--hit)" strokeWidth="2.2" />
          <path className="s-draw" style={d(500)} pathLength={1} d="M0 26 L120 27 L160 30 L190 58 L220 66 L300 68" fill="none" stroke="var(--danger)" strokeWidth="2.2" strokeLinejoin="round" />
        </svg>
        <span className="absolute right-0 top-0 text-[10px] font-semibold text-hit">You · ₹1,249</span>
        <span className="s-pop absolute bottom-0 right-0 text-[10px] font-semibold text-danger" style={d(1400)}>Rival · ₹999 ▼20%</span>
      </div>
      <div className="s-pop rounded-xl p-3 ring-1 ring-current/15" style={d(1700)}>
        <p className="text-[11.5px] leading-snug">
          <b>Don&apos;t match.</b> Show MRP ₹1,599 next to your price and add a 2-pack at ₹2,199.
        </p>
        <div className="mt-2.5 flex items-center gap-2">
          <span className="s-approve rounded-full bg-brand px-3.5 py-1 text-[11px] font-semibold text-brand-fg">Approve</span>
          <span className="rounded-full px-3 py-1 text-[11px] font-medium opacity-60 ring-1 ring-current/20">Edit</span>
          <span className="ml-auto font-mono text-[9.5px] uppercase tracking-[0.1em] opacity-45">Needs you</span>
        </div>
      </div>
    </div>
  );
}

export const SCENES: Scene[] = [
  {
    stage: 'Create', surface: 'Kartos Studio', title: ['Ads that', 'stop the scroll.'],
    thought: 'Skincare buyers trust real skin. Shipping 4 UGC cuts, keeping the winner, killing the rest.',
    principle: 'Social proof', why: 'People trust people who look like them.',
    result: ['2.9%', 'CTR, vs 1.1% before'], gain: 9860, Visual: CreateVisual,
    note: { text: 'the winner!', at: { top: 70, left: -104 }, dir: 'down-right', tilt: -6 },
  },
  {
    stage: 'Target', surface: 'Meta Ads', title: ['Spend follows', 'your best buyers.'],
    thought: 'Broad is tired. Your Champions share 3 traits. Moving ₹18k to people like them.',
    principle: 'Similarity', why: 'Your best buyers point to the next ones.',
    result: ['3.4x', 'ROAS, up from 1.4x'], gain: 22400, Visual: TargetVisual,
    note: { text: '₹18k moved here', at: { top: 112, right: 40 }, dir: 'up-left', tilt: -3 },
  },
  {
    stage: 'Engage', surface: 'WhatsApp', title: ['She left.', 'She came back.'],
    thought: 'UPI failed and she left. Reserving her cart. Losing it stings more than a discount pleases.',
    principle: 'Loss aversion', why: 'Losing hurts twice as much as winning feels good.',
    result: ['₹1,400', 'recovered, no discount'], gain: 1400, Visual: EngageVisual,
    note: { text: '4 min later', at: { top: 64, left: -98 }, dir: 'down-right', tilt: -6 },
  },
  {
    stage: 'Retain', surface: 'WhatsApp · day 24', title: ['Day 24.', 'Right on cue.'],
    thought: 'A 30 ml bottle lasts about 25 days. Nudging on day 24, before she shops anywhere else.',
    principle: 'Habit cue', why: 'The right nudge at the moment of need.',
    result: ['2nd', 'order, on autopilot'], gain: 1249, Visual: RetainVisual,
    note: { text: 'not day 30!', at: { top: 150, right: 18 }, dir: 'up-right', tilt: 4 },
  },
  {
    stage: 'Intel', surface: 'Market watch', title: ['A rival moved.', 'You decide.'],
    thought: 'Rival cut 20%. Matching costs ₹42k in margin. Re-anchoring on MRP instead. Your call.',
    principle: 'Anchoring', why: 'Prices are judged against the first number seen.',
    result: ['₹42k', 'margin kept'], Visual: IntelVisual,
    note: { text: 'your call', at: { top: 150, left: -92 }, dir: 'down-right', tilt: -5 },
  },
];
