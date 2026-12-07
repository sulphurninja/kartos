'use client';

import { useState } from 'react';
import { SCHEME_COOKIE, THEME_COOKIE, THEMES, type ThemeId } from '@/lib/brand';

function setCookie(name: string, value: string) {
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
}

export function SchemeToggle() {
  const toggle = () => {
    const html = document.documentElement;
    const next = html.getAttribute('data-mode') === 'dark' ? 'light' : 'dark';
    html.setAttribute('data-mode', next);
    setCookie(SCHEME_COOKIE, next);
  };
  return (
    <button
      onClick={toggle}
      aria-label="Toggle light and dark"
      title="Light / dark"
      className="grid size-8 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
    >
      {/* Half-filled disc: one icon for both states, rotates on switch. */}
      <svg viewBox="0 0 16 16" className="size-4 transition-transform duration-500 ease-[var(--ease)] [html[data-mode=dark]_&]:rotate-180">
        <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" />
      </svg>
    </button>
  );
}

/**
 * Theme picker for Settings. Each option renders a miniature of the real UI
 * in that palette (via [data-preview-theme]), so people choose by seeing,
 * not by reading a colour name.
 */
export function ThemePicker({ initial }: { initial: ThemeId }) {
  const [theme, setTheme] = useState<ThemeId>(initial);
  const choose = (id: ThemeId) => {
    setTheme(id);
    document.documentElement.setAttribute('data-theme-name', id);
    setCookie(THEME_COOKIE, id);
  };
  return (
    <div role="radiogroup" aria-label="Theme" className="grid gap-3 sm:grid-cols-2">
      {(Object.keys(THEMES) as ThemeId[]).map((id) => {
        const on = theme === id;
        return (
          <button
            key={id}
            role="radio"
            aria-checked={on}
            onClick={() => choose(id)}
            className={`group overflow-hidden rounded-lg text-left ring-1 transition-shadow duration-200 ${
              on ? 'ring-2 ring-brand' : 'ring-line hover:ring-line-strong'
            }`}
          >
            <ThemeMiniature id={id} />
            <div className="flex items-start gap-3 border-t border-line bg-surface px-3.5 py-3">
              <span
                className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-full ring-1 ${on ? 'bg-brand ring-brand' : 'ring-line-strong'}`}
              >
                {on && <span className="size-1.5 rounded-full bg-brand-fg" />}
              </span>
              <div>
                <p className="text-[13.5px] font-semibold">{THEMES[id].label}</p>
                <p className="mt-0.5 text-[12.5px] text-ink-3">{THEMES[id].blurb}</p>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

function ThemeMiniature({ id }: { id: ThemeId }) {
  return (
    <div data-preview-theme={id} className="dot-grid flex h-[132px] gap-2 bg-[var(--canvas)] p-3">
      <div className="flex w-[58px] flex-col gap-1.5 rounded-md bg-[var(--surface)] p-1.5 ring-1 ring-[var(--border)]">
        <span className="h-2 w-6 rounded-sm bg-[var(--brand)]" />
        <span className="mt-1 h-1.5 w-10 rounded-sm bg-[var(--brand-subtle)]" />
        <span className="h-1.5 w-8 rounded-sm bg-[var(--surface-sunken)]" />
        <span className="h-1.5 w-9 rounded-sm bg-[var(--surface-sunken)]" />
      </div>
      <div className="flex flex-1 flex-col gap-2">
        <div className="flex items-center gap-1.5 rounded-md bg-[var(--surface)] p-2 ring-1 ring-[var(--border)]">
          <span className="size-1.5 rounded-full bg-[var(--hit)]" />
          <span className="h-1.5 w-16 rounded-sm bg-[var(--text)] opacity-80" />
          <span className="ml-auto h-4 w-10 rounded-full bg-[var(--brand)]" />
        </div>
        <div className="grid flex-1 grid-cols-3 gap-1.5">
          {['var(--tier-champion)', 'var(--tier-loyal)', 'var(--tier-risk)'].map((c) => (
            <div key={c} className="flex flex-col justify-end gap-1 rounded-md bg-[var(--surface)] p-1.5 ring-1 ring-[var(--border)]">
              <span className="h-2.5 w-7 rounded-sm bg-[var(--text)] opacity-70" />
              <span className="h-1 rounded-full" style={{ background: c }} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
