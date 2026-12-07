import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { Geist, Geist_Mono, Bricolage_Grotesque, Caveat } from 'next/font/google';
import { BRAND, DEFAULT_THEME, THEMES, THEME_COOKIE, SCHEME_COOKIE, type ThemeId } from '@/lib/brand';
import './globals.css';

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });
/** Display: headlines, big numbers, the wordmark. Has character at heavy weights. */
const display = Bricolage_Grotesque({
  variable: '--font-display-face',
  subsets: ['latin'],
  axes: ['opsz', 'wdth'],
});
/** Hand: margin notes and annotations only. A little goes a long way. */
const hand = Caveat({ variable: '--font-hand-face', subsets: ['latin'], weight: ['600', '700'] });

export const metadata: Metadata = {
  title: { default: `${BRAND.name}: ${BRAND.tagline}`, template: `%s · ${BRAND.name}` },
  description: BRAND.description,
};

/**
 * Sets the colour scheme before first paint when the visitor has no saved
 * preference, so there is no light-to-dark flash. Saved preferences are
 * applied server-side from cookies below.
 */
const SCHEME_BOOT = `(function(){try{var h=document.documentElement;if(!h.getAttribute('data-mode')){h.setAttribute('data-mode',window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');}}catch(e){}})();`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const themeCookie = jar.get(THEME_COOKIE)?.value as ThemeId | undefined;
  const theme: ThemeId = themeCookie && themeCookie in THEMES ? themeCookie : DEFAULT_THEME;
  const scheme = jar.get(SCHEME_COOKIE)?.value;

  return (
    <html
      lang="en"
      data-theme-name={theme}
      data-mode={scheme === 'dark' || scheme === 'light' ? scheme : undefined}
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${display.variable} ${hand.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: SCHEME_BOOT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
