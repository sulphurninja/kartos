import type { ReactNode, SVGProps } from 'react';

/**
 * Kartos glyphs: the product's own icon set, drawn on a 24px grid with one
 * stroke weight, rounded joins and a "duo" layer. The duo layer is a soft
 * tint at rest and turns lime on the active page (see .glyph-duo in
 * globals.css), which is the set's signature. Use these for anything that
 * names a part of the product; keep plain utility glyphs (close, plus,
 * chevrons, spinners) from lucide.
 */
export type GlyphProps = Omit<SVGProps<SVGSVGElement>, 'children'> & { strokeWidth?: number | string };
export type GlyphComponent = (props: GlyphProps) => ReactNode;

function glyph(name: string, body: ReactNode): GlyphComponent {
  const G = ({ className, strokeWidth = 1.7, ...rest }: GlyphProps) => (
    <svg
      viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"
      className={className} aria-hidden data-glyph={name} {...rest}
    >
      {body}
    </svg>
  );
  G.displayName = `Glyph.${name}`;
  return G;
}

const duo = 'glyph-duo';

/* ── Overview ─────────────────────────────────────────────────── */
export const Home = glyph('home', <>
  <rect className={duo} x="13.5" y="13.5" width="7" height="7" rx="2" />
  <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
  <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
  <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
  <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
</>);

export const Agent = glyph('agent', <>
  <rect className={duo} x="4" y="7" width="16" height="13" rx="4.5" />
  <rect x="4" y="7" width="16" height="13" rx="4.5" />
  <path d="M12 7V4.2" />
  <circle cx="12" cy="3.2" r="1.2" fill="currentColor" stroke="none" />
  <circle cx="9.3" cy="13" r="1.15" fill="currentColor" stroke="none" />
  <circle cx="14.7" cy="13" r="1.15" fill="currentColor" stroke="none" />
  <path d="M10.2 16.3c1.1.6 2.5.6 3.6 0" />
</>);

export const Analytics = glyph('analytics', <>
  <rect className={duo} x="15.5" y="4" width="4" height="16" rx="1.4" />
  <rect x="4.5" y="12.5" width="4" height="7.5" rx="1.4" />
  <rect x="10" y="8.5" width="4" height="11.5" rx="1.4" />
  <rect x="15.5" y="4" width="4" height="16" rx="1.4" />
</>);

/* ── Acquire ──────────────────────────────────────────────────── */
export const Ads = glyph('ads', <>
  <circle className={duo} cx="11" cy="13" r="3.6" />
  <circle cx="11" cy="13" r="7.5" />
  <circle cx="11" cy="13" r="3.6" />
  <path d="M11 13l8.5-8.5" />
  <path d="M16.2 4.6h3.2v3.2" />
</>);

export const Studio = glyph('studio', <>
  <path className={duo} d="M3.5 16.5l4.7-4.7a1.4 1.4 0 012 0l3.3 3.3 1.8-1.8a1.4 1.4 0 012 0l3.2 3.2V17a2.5 2.5 0 01-2.5 2.5H6A2.5 2.5 0 013.5 17z" />
  <rect x="3.5" y="5.5" width="17" height="14" rx="2.5" />
  <path d="M3.5 16.5l4.7-4.7a1.4 1.4 0 012 0l3.3 3.3 1.8-1.8a1.4 1.4 0 012 0l3.2 3.2" />
  <path d="M16 3.2v3.6M14.2 5h3.6" />
</>);

export const Radar = glyph('radar', <>
  <path className={duo} d="M12 12l5.9-5.9A8.4 8.4 0 0120.4 12z" />
  <circle cx="12" cy="12" r="8.4" />
  <circle cx="12" cy="12" r="4.3" />
  <path d="M12 12l5.9-5.9" />
  <circle cx="7.6" cy="9" r="1.15" fill="currentColor" stroke="none" />
  <circle cx="15.2" cy="16" r="1.15" fill="currentColor" stroke="none" />
</>);

export const Visitors = glyph('visitors', <>
  <path className={duo} d="M6 4.8l12.6 5.6-5.6 1.8-1.9 5.9z" />
  <path d="M6 4.8l12.6 5.6-5.6 1.8-1.9 5.9z" />
  <path d="M13 12.2l4.6 4.6" />
  <path d="M3.5 13.5a8 8 0 002.2 4.3M3.3 9.6c.1-.6.3-1.2.5-1.7" />
</>);

/* ── Convert ──────────────────────────────────────────────────── */
export const Cart = glyph('cart', <>
  <path className={duo} d="M6.5 8h13.4l-1.6 6.2a1.5 1.5 0 01-1.5 1.1H8.1z" />
  <path d="M3 4.5h2.1a1 1 0 011 .8l2 9.9a1.5 1.5 0 001.5 1.2h7.7a1.5 1.5 0 001.5-1.1L20.4 8H6.5" />
  <circle cx="9.8" cy="19.6" r="1.25" fill="currentColor" stroke="none" />
  <circle cx="16.6" cy="19.6" r="1.25" fill="currentColor" stroke="none" />
</>);

export const Cod = glyph('cod', <>
  <circle className={duo} cx="12" cy="12" r="2.8" />
  <rect x="2.8" y="6" width="18.4" height="12" rx="2.6" />
  <circle cx="12" cy="12" r="2.8" />
  <path d="M6.3 9.5v.01M17.7 14.5v.01" strokeWidth="2.4" />
</>);

export const Offer = glyph('offer', <>
  <path className={duo} d="M3.5 11.8V5A1.5 1.5 0 015 3.5h6.8l8.4 8.4a1.6 1.6 0 010 2.2l-6.1 6.1a1.6 1.6 0 01-2.2 0z" />
  <path d="M3.5 11.8V5A1.5 1.5 0 015 3.5h6.8l8.4 8.4a1.6 1.6 0 010 2.2l-6.1 6.1a1.6 1.6 0 01-2.2 0z" />
  <circle cx="8" cy="8" r="1.4" />
  <path d="M10.6 15.6l4.6-4.6" />
</>);

/* ── Engage ───────────────────────────────────────────────────── */
export const Journey = glyph('journey', <>
  <circle className={duo} cx="6" cy="6" r="2.4" />
  <circle cx="6" cy="6" r="2.4" />
  <path d="M8.4 6h6.85a3 3 0 010 6h-6.5a3 3 0 000 6h6.85" />
  <path d="M14 15.6l2.4 2.4-2.4 2.4" />
</>);

export const Campaign = glyph('campaign', <>
  <path className={duo} d="M4 10.2v3.6a1.2 1.2 0 001.2 1.2h1.9l7.4 4.3V4.7L7.1 9H5.2A1.2 1.2 0 004 10.2z" />
  <path d="M4 10.2v3.6a1.2 1.2 0 001.2 1.2h1.9l7.4 4.3V4.7L7.1 9H5.2A1.2 1.2 0 004 10.2z" />
  <path d="M18 9.3a4 4 0 010 5.4M20.2 7a7.2 7.2 0 010 10" />
  <path d="M7.4 15.3l1 4.2" />
</>);

export const Message = glyph('message', <>
  <path className={duo} d="M4 6.6A2.6 2.6 0 016.6 4h10.8A2.6 2.6 0 0120 6.6v7.8a2.6 2.6 0 01-2.6 2.6h-7l-4.6 3.4V17h-.2A2.6 2.6 0 014 14.4z" />
  <path d="M4 6.6A2.6 2.6 0 016.6 4h10.8A2.6 2.6 0 0120 6.6v7.8a2.6 2.6 0 01-2.6 2.6h-7l-4.6 3.4V17h-.2A2.6 2.6 0 014 14.4z" />
  <path d="M8.8 10.6l2.1 2.1 4.3-4.3" />
</>);

export const Phone = glyph('phone', <>
  <path className={duo} d="M5 4.5h3.2l1.6 4-2 1.2a9.6 9.6 0 006.5 6.5l1.2-2 4 1.6V19a1.5 1.5 0 01-1.6 1.5A15.5 15.5 0 013.5 6.1 1.5 1.5 0 015 4.5z" />
  <path d="M5 4.5h3.2l1.6 4-2 1.2a9.6 9.6 0 006.5 6.5l1.2-2 4 1.6V19a1.5 1.5 0 01-1.6 1.5A15.5 15.5 0 013.5 6.1 1.5 1.5 0 015 4.5z" />
</>);

/* ── Retain ───────────────────────────────────────────────────── */
export const Customers = glyph('customers', <>
  <circle className={duo} cx="16.4" cy="9.4" r="2.6" />
  <circle cx="9" cy="8.4" r="3.2" />
  <path d="M3.4 19.2a5.6 5.6 0 0111.2 0" />
  <circle cx="16.4" cy="9.4" r="2.6" />
  <path d="M15.6 14.1a4.9 4.9 0 015 5.1" />
</>);

export const Person = glyph('person', <>
  <circle className={duo} cx="12" cy="8.2" r="3.6" />
  <circle cx="12" cy="8.2" r="3.6" />
  <path d="M5.2 20a6.8 6.8 0 0113.6 0" />
</>);

export const Team = glyph('team', <>
  <circle className={duo} cx="9.5" cy="8.4" r="3.2" />
  <circle cx="9.5" cy="8.4" r="3.2" />
  <path d="M3.8 19.2a5.7 5.7 0 0111.4 0" />
  <path d="M18.5 8v6M15.5 11h6" />
</>);

export const Segments = glyph('segments', <>
  <path className={duo} d="M12 6.55a6 6 0 010 10.9 6 6 0 010-10.9z" />
  <circle cx="9.3" cy="12" r="6" />
  <circle cx="14.7" cy="12" r="6" />
</>);

export const Loyalty = glyph('loyalty', <>
  <path className={duo} d="M4.2 17l-.9-9.3 4.9 3.9L12 5.3l3.8 6.3 4.9-3.9-.9 9.3z" />
  <path d="M4.2 17l-.9-9.3 4.9 3.9L12 5.3l3.8 6.3 4.9-3.9-.9 9.3z" />
  <path d="M5 20.3h14" />
</>);

export const Returns = glyph('returns', <>
  <path className={duo} d="M4 8.3l8-4 8 4-8 4z" />
  <path d="M4 8.3l8-4 8 4v7.4l-8 4-8-4z" />
  <path d="M4 8.3l8 4 8-4M12 12.3v7.4" />
  <path d="M16.6 13.2l-2 1-.1-2.2" />
</>);

/* ── Workspace ────────────────────────────────────────────────── */
export const Integrations = glyph('integrations', <>
  <rect className={duo} x="13" y="13" width="7.5" height="7.5" rx="2.2" />
  <rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2.2" />
  <rect x="13" y="13" width="7.5" height="7.5" rx="2.2" />
  <path d="M11 7.25h2.7a3 3 0 013 3V13M13 16.75h-2.7a3 3 0 01-3-3V11" />
</>);

export const Settings = glyph('settings', <>
  <circle className={duo} cx="15" cy="7.5" r="2.3" />
  <circle className={duo} cx="9" cy="16.5" r="2.3" />
  <path d="M4 7.5h8.7M17.3 7.5H20M4 16.5h2.7M11.3 16.5H20" />
  <circle cx="15" cy="7.5" r="2.3" />
  <circle cx="9" cy="16.5" r="2.3" />
</>);

export const Store = glyph('store', <>
  <path className={duo} d="M3.8 9.4L5.3 4.5h13.4l1.5 4.9a2.7 2.7 0 01-5.4.2 2.7 2.7 0 01-5.4 0 2.7 2.7 0 01-5.6-.2z" />
  <path d="M3.8 9.4L5.3 4.5h13.4l1.5 4.9a2.7 2.7 0 01-5.4.2 2.7 2.7 0 01-5.4 0 2.7 2.7 0 01-5.6-.2z" />
  <path d="M5.4 12.2v7.3h13.2v-7.3M10 19.5v-4h4v4" />
</>);

export const Bag = glyph('bag', <>
  <path className={duo} d="M5.4 8h13.2l-1 11.4a1.6 1.6 0 01-1.6 1.4H8a1.6 1.6 0 01-1.6-1.4z" />
  <path d="M5.4 8h13.2l-1 11.4a1.6 1.6 0 01-1.6 1.4H8a1.6 1.6 0 01-1.6-1.4z" />
  <path d="M9 10.5V7a3 3 0 016 0v3.5" />
</>);

/* ── Making things ────────────────────────────────────────────── */
export const Spark = glyph('spark', <>
  <path className={duo} d="M11 3.5c.7 4 2.7 6 6.7 6.7-4 .7-6 2.7-6.7 6.7-.7-4-2.7-6-6.7-6.7 4-.7 6-2.7 6.7-6.7z" />
  <path d="M11 3.5c.7 4 2.7 6 6.7 6.7-4 .7-6 2.7-6.7 6.7-.7-4-2.7-6-6.7-6.7 4-.7 6-2.7 6.7-6.7z" />
  <path d="M18.5 15.5v4.5M16.25 17.75h4.5" />
</>);

export const Bolt = glyph('bolt', <>
  <path className={duo} d="M13.2 3L5.4 13.4h5.8L10.2 21l8.4-10.6h-5.9z" />
  <path d="M13.2 3L5.4 13.4h5.8L10.2 21l8.4-10.6h-5.9z" />
</>);

export const Image = glyph('image', <>
  <circle className={duo} cx="15.6" cy="9.4" r="1.9" />
  <rect x="3.5" y="4.5" width="17" height="15" rx="2.6" />
  <circle cx="15.6" cy="9.4" r="1.9" />
  <path d="M3.5 16.4l4.8-4.8a1.4 1.4 0 012 0l6.4 6.4" />
</>);

export const Video = glyph('video', <>
  <path className={duo} d="M15.5 10.4l4.4-2.6a.7.7 0 011.1.6v7.2a.7.7 0 01-1.1.6l-4.4-2.6z" />
  <rect x="3" y="6" width="12.5" height="12" rx="2.6" />
  <path d="M15.5 10.4l4.4-2.6a.7.7 0 011.1.6v7.2a.7.7 0 01-1.1.6l-4.4-2.6" />
</>);

export const Text = glyph('text', <>
  <rect className={duo} x="7" y="18.2" width="10" height="2.3" rx="1.15" />
  <path d="M5 7V5.2h14V7M12 5.2v10.6M9.5 15.8h5" />
</>);

/** Remix: their card behind, ours in front, with a turn arrow between them. */
export const Remix = glyph('remix', <>
  <rect className={duo} x="9.5" y="9" width="11" height="11.5" rx="2.4" />
  <rect x="3.5" y="3.5" width="9.5" height="10" rx="2.2" />
  <rect x="9.5" y="9" width="11" height="11.5" rx="2.4" />
  <path d="M16 3.8a4.2 4.2 0 014.2 4.2v.4M18.6 6.9l1.6 1.6 1.6-1.6" />
</>);

export const Flame = glyph('flame', <>
  <path className={duo} d="M12 3.6c.5 3.2 4.7 4.8 4.7 9.8a4.7 4.7 0 01-9.4 0c0-2.4 1.2-3.8 2.3-4.8.2 1.7 1 2.7 2.1 2.7-.1-2.6-.3-5.2.3-7.7z" />
  <path d="M12 3.6c.5 3.2 4.7 4.8 4.7 9.8a4.7 4.7 0 01-9.4 0c0-2.4 1.2-3.8 2.3-4.8.2 1.7 1 2.7 2.1 2.7-.1-2.6-.3-5.2.3-7.7z" />
</>);

/** Anything that renders as an icon: a Kartos glyph or a lucide icon. */
export type IconType = import('react').ComponentType<{ className?: string; strokeWidth?: number | string }>;
