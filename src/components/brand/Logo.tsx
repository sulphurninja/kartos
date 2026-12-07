import { BRAND } from '@/lib/brand';

/**
 * The Kartos mark: a bold K whose upper arm launches into the lime dot,
 * growth taking off. Strokes take the current text colour, the dot takes
 * --hit. `live` makes the dot ping.
 */
export function LogoMark({
  size = 24,
  live = false,
  className = '',
  dotClassName = 'bg-hit',
}: {
  size?: number;
  live?: boolean;
  className?: string;
  /** Override when the mark sits on a hit-coloured surface. */
  dotClassName?: string;
}) {
  const dot = size * 0.25;
  return (
    <span className={`relative inline-grid place-items-center ${className}`} style={{ width: size, height: size }} aria-hidden>
      <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6.5 4.5v15" />
        <path d="M6.5 13.5l7.2-6.8" />
        <path d="M10.6 10.4l6.9 9.1" />
      </svg>
      <span
        className={`absolute rounded-full ${dotClassName} ${live ? 'hit-live' : ''}`}
        style={{ width: dot, height: dot, left: size * 0.66, top: size * 0.12 }}
      />
    </span>
  );
}

/** Mark + wordmark. */
export function Logo({ size = 22, live = false, className = '' }: { size?: number; live?: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`} aria-label={BRAND.name}>
      <LogoMark size={size} live={live} />
      <span className="font-display font-bold leading-none tracking-[-0.045em]" style={{ fontSize: size * 0.98 }}>
        {BRAND.name.toLowerCase()}
      </span>
    </span>
  );
}
