/**
 * Every user-facing name lives here only, so a rename is a one-file change.
 */
export const BRAND = {
  /** Kart + OS: the operating system a D2C brand runs on. */
  name: 'Kartos',
  domain: 'kartos.ai',
  tagline: 'The growth OS for D2C brands',
  description:
    'Ads, AI creatives, competitor intel, cart recovery, COD and RTO control, WhatsApp journeys, segments and loyalty, on one customer graph. Works with Shopify, GoKwik and Zaptick. An agent runs it and checks with you before the big calls.',
} as const;

/**
 * Midnight & Lime: Shopify-admin clarity with fintech-grade boldness.
 * Midnight carries the UI, lime marks the moment, green means success,
 * blue means money and trust. Tokens live in globals.css.
 */
export const THEMES = {
  midnight: { label: 'Midnight', blurb: 'Midnight ink, cool neutrals and a lime spark. The Kartos look.' },
} as const;

export type ThemeId = keyof typeof THEMES;
export const DEFAULT_THEME: ThemeId = 'midnight';
export const THEME_COOKIE = 'hn_theme';
/** Light or dark. Separate from the theme (palette). */
export const SCHEME_COOKIE = 'hn_scheme';
