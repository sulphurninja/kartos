/**
 * Hand-made marks: a highlighter swipe and a margin note with a drawn arrow.
 * Shapes are deliberately a little uneven so they read as made by a person.
 */

/** Irregular highlighter swipe behind a word. Wipes in left to right. */
export function Marker({ children, delay = 250 }: { children: React.ReactNode; delay?: number }) {
  return (
    <span className="relative inline-block whitespace-nowrap px-[0.18em]">
      <svg
        aria-hidden
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        className="marker-wipe absolute inset-x-0 -bottom-[0.06em] -top-[0.02em] h-[calc(100%+0.08em)] w-full"
        style={{ animationDelay: `${delay}ms` }}
      >
        <path d="M1.5 4 C 22 1, 58 0.5, 98.5 2.5 L 97 37 C 66 40, 31 39, 2.5 38.5 C 3.5 28, 0.5 15, 1.5 4 Z" fill="var(--hit)" />
      </svg>
      <span className="relative text-[var(--marker-ink)]">{children}</span>
    </span>
  );
}

export type ArrowDir = 'down-left' | 'down-right' | 'up-left' | 'up-right';

const FLIP: Record<ArrowDir, string> = {
  'down-left': 'none',
  'down-right': 'scaleX(-1)',
  'up-left': 'scaleY(-1)',
  'up-right': 'scale(-1, -1)',
};

/** A curvy marker arrow. Base shape points down-left; flips for the rest. */
function DrawnArrow({ dir, delay }: { dir: ArrowDir; delay: number }) {
  return (
    <svg aria-hidden viewBox="0 0 56 44" className="h-[40px] w-[52px] shrink-0 overflow-visible" style={{ transform: FLIP[dir] }}>
      <path
        className="s-draw"
        pathLength={1}
        style={{ animationDelay: `${delay}ms`, animationDuration: '600ms' }}
        d="M51 3 C 38 4, 20 11, 10 37"
        fill="none" stroke="var(--hit)" strokeWidth="2.4" strokeLinecap="round"
      />
      <path
        className="s-draw"
        pathLength={1}
        style={{ animationDelay: `${delay + 450}ms`, animationDuration: '260ms' }}
        d="M4.5 26.5 L 10 38 L 19.5 30.5"
        fill="none" stroke="var(--hit)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"
      />
    </svg>
  );
}

export interface NoteSpec {
  text: string;
  /** Position relative to the scene window. */
  at: React.CSSProperties;
  dir: ArrowDir;
  tilt?: number;
}

/** Handwritten note + arrow, pinned around the scene window. */
export function HandNote({ note, delay = 1600 }: { note: NoteSpec; delay?: number }) {
  const up = note.dir.startsWith('up');
  const left = note.dir.endsWith('left');
  return (
    <div
      aria-hidden
      className={`pointer-events-none absolute z-20 flex ${up ? 'flex-col-reverse' : 'flex-col'} ${left ? 'items-start' : 'items-end'}`}
      style={note.at}
    >
      <p
        className="s-pop whitespace-nowrap font-hand text-[23px] font-bold leading-none text-hit"
        style={{ animationDelay: `${delay}ms`, transform: `rotate(${note.tilt ?? -4}deg)` }}
      >
        {note.text}
      </p>
      <span className={left ? '-ml-1' : '-mr-1'}>
        <DrawnArrow dir={note.dir} delay={delay + 150} />
      </span>
    </div>
  );
}
