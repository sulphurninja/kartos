'use client';

import { useEffect, useRef, useState } from 'react';
import { LogoMark } from '@/components/brand/Logo';
import { HandNote, Marker } from './Hand';
import { SCENES } from './scenes';

const SCENE_MS = 6200;
const START_TOTAL = 184220;

/** Rupees with Indian grouping. */
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

function useReducedMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduce(mq.matches);
    const on = () => setReduce(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduce;
}

/** Types `text` out once per `key`. Instant when motion is reduced. */
function useTyped(text: string, key: number, instant: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (instant) { setN(text.length); return; }
    setN(0);
    let i = 0;
    let timer = setTimeout(function tick() {
      i += 1;
      setN(i);
      if (i < text.length) timer = setTimeout(tick, 14 + Math.random() * 16);
    }, 700);
    return () => clearTimeout(timer);
  }, [text, key, instant]);
  return text.slice(0, n);
}

/** Eases a number toward `target`. */
function useCountUp(target: number) {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / 1100);
      setValue(a + (target - a) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return value;
}

export function AgentStory() {
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const scene = SCENES[i]!;

  // Auto-advance like a story. Hover pauses; reduced motion never auto-plays.
  useEffect(() => {
    if (paused || reduce) return;
    const t = setTimeout(() => setI((x) => (x + 1) % SCENES.length), SCENE_MS);
    return () => clearTimeout(t);
  }, [i, paused, reduce]);

  const earned = SCENES.slice(0, i + 1).reduce((s, x) => s + (x.gain ?? 0), 0);
  const total = useCountUp(START_TOTAL + earned);
  const thought = useTyped(scene.thought, i, reduce);
  const typing = thought.length < scene.thought.length;

  return (
    <div className="relative w-full" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      {/* ── Header: the agent is live, and it is making money ── */}
      <div className="mb-6 flex items-end justify-between gap-4">
        <div className="flex items-center gap-2">
          <LogoMark size={18} live />
          <p className="font-display text-[15px] font-bold tracking-[-0.01em]">Your agent is live</p>
        </div>
        <div className="text-right">
          <p className="num font-display text-[40px] font-extrabold leading-none tracking-[-0.045em] text-hit">{inr(total)}</p>
          <p className="mt-1 text-[12px] opacity-55">made by your agent today · example store</p>
        </div>
      </div>

      {/* ── Stage chips ──────────────────────────────────────── */}
      <div className="mb-8 flex flex-wrap gap-1.5" role="tablist" aria-label="Funnel stages">
        {SCENES.map((s, k) => {
          const active = k === i;
          const done = k < i;
          return (
            <button
              key={s.stage}
              role="tab"
              aria-selected={active}
              onClick={() => setI(k)}
              className={`relative flex h-9 items-center gap-1.5 overflow-hidden rounded-full px-3 font-display text-[14px] font-bold tracking-[-0.01em] transition-all duration-300 ease-[var(--ease)] ${
                active
                  ? '-rotate-2 bg-hit text-[var(--marker-ink)] hard-shadow-ink'
                  : done
                    ? 'ring-[1.5px] ring-current/35 hover:ring-current/60'
                    : 'opacity-45 ring-[1.5px] ring-current/20 hover:opacity-75'
              }`}
            >
              {active && !reduce && (
                <span
                  key={`p${i}`}
                  aria-hidden
                  className="story-fill absolute inset-y-0 left-0 bg-black/[0.12]"
                  style={{ animationDuration: `${SCENE_MS}ms`, animationPlayState: paused ? 'paused' : 'running' }}
                />
              )}
              {active && <span className="relative font-mono text-[10.5px] font-medium opacity-60">{String(k + 1).padStart(2, '0')}</span>}
              <span className="relative">{s.stage}</span>
            </button>
          );
        })}
      </div>

      {/* ── Scene ────────────────────────────────────────────── */}
      <div key={i} className="story-scene">
        <h2 className="font-display text-[40px] font-extrabold leading-[1.04] tracking-[-0.04em]">
          {scene.title[0]} <Marker>{scene.title[1]}</Marker>
        </h2>

        {/* The surface where it happens, annotated by hand. */}
        <div className="relative mt-6">
          <HandNote note={scene.note} />
          <div className="overflow-hidden rounded-2xl panel-win hard-shadow">
            <div className="flex h-9 items-center gap-2 border-b border-current/10 px-3.5">
              <span className="font-display text-[12.5px] font-bold">{scene.surface}</span>
              <span className="ml-auto flex items-center gap-1.5 text-[10.5px] font-medium opacity-55">
                <span className="relative size-1.5 rounded-full bg-hit hit-live" />
                live
              </span>
            </div>
            <div className="relative h-[236px] p-4">
              <scene.Visual />
            </div>
          </div>
        </div>

        {/* The agent thinking out loud */}
        <div className="mt-6 flex items-start gap-2.5">
          <span className="mt-[2px] grid size-6 shrink-0 place-items-center rounded-full bg-hit text-[var(--marker-ink)]">
            <LogoMark size={12} dotClassName="bg-[var(--panel-bg)]" />
          </span>
          <p className="min-h-[42px] font-mono text-[13px] leading-[1.6]">
            {thought}
            {typing && <span className="ml-0.5 inline-block h-[14px] w-[7px] translate-y-[2px] bg-hit story-caret" />}
          </p>
        </div>

        {/* The lever it pulled (sticker) and what it got (stamp) */}
        <div className="mt-5 flex items-center gap-4">
          <div className="sticker-in flex-1 rounded-xl p-3.5 panel-win hard-shadow-ink">
            <p className="font-hand text-[19px] font-bold leading-none text-hit">why it works</p>
            <p className="mt-1.5 font-display text-[20px] font-extrabold leading-tight tracking-[-0.02em]">{scene.principle}</p>
            <p className="mt-0.5 text-[12.5px] opacity-65">{scene.why}</p>
          </div>
          <div className="stamp-in w-[168px] rounded-xl px-3.5 py-3 ring-2 ring-hit">
            <p className="num font-display text-[34px] font-extrabold leading-none tracking-[-0.04em] text-hit">{scene.result[0]}</p>
            <p className="mt-1.5 text-[12px] leading-snug opacity-75">{scene.result[1]}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
