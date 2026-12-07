'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ChevronsUpDown, LogOut, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import type { IconType } from '@/components/brand/glyphs';
import { GROUPS, ALL_VIEWS, locate } from '@/lib/nav';
import { BRAND } from '@/lib/brand';
import { LogoMark } from '@/components/brand/Logo';
import { cx } from '@/components/ui/kit';

const COLLAPSE_KEY = 'kartos_sidebar';

/**
 * Left rail. Groups are verbs (Acquire, Convert, Engage, Retain), so the
 * merchant finds a page by what they want to do. `[` collapses it, and
 * "G then key" jumps anywhere (keys shown on hover).
 */
export function Sidebar({
  workspaceName, userName, userEmail, role, live, badges,
}: {
  workspaceName: string;
  userName?: string;
  userEmail: string;
  role: string;
  live: boolean;
  /** Small counts beside a page, e.g. moves waiting for approval. */
  badges?: Record<string, number>;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { view: active } = locate(pathname);
  const [collapsed, setCollapsed] = useState(false);
  const [menu, setMenu] = useState(false);

  useEffect(() => { try { setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1'); } catch { /* storage off */ } }, []);
  const toggle = () => setCollapsed((c) => { try { localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1'); } catch { /* */ } return !c; });

  useEffect(() => {
    let pendingG = 0;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || t?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      if (e.key === '[') { e.preventDefault(); toggle(); return; }
      if (e.key.toLowerCase() === 'g') { pendingG = Date.now(); return; }
      if (Date.now() - pendingG < 900) {
        const v = ALL_VIEWS.find((x) => x.key === e.key.toLowerCase());
        if (v) { e.preventDefault(); router.push(v.href); }
        pendingG = 0;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router]);

  const initials = (userName ?? userEmail).split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((s) => s[0]!.toUpperCase()).join('');

  return (
    <aside
      className={cx(
        'sticky top-0 z-30 hidden h-screen shrink-0 flex-col border-r border-line bg-surface-2 transition-[width] duration-200 ease-[var(--ease)] md:flex',
        collapsed ? 'w-[60px]' : 'w-[244px]',
      )}
    >
      <div className={cx('flex h-[var(--topbar-h)] items-center gap-2.5 border-b border-line', collapsed ? 'justify-center px-0' : 'px-4')}>
        <Link href="/app" className="flex min-w-0 items-center gap-2.5" title={BRAND.name}>
          <span className="grid size-7 shrink-0 place-items-center rounded-[8px] bg-[var(--midnight)] text-white shadow-sm ring-1 ring-black/5">
            <LogoMark size={17} live={live} dotClassName="bg-hit" />
          </span>
          {!collapsed && (
            <span className="min-w-0">
              <span className="block font-display text-[15px] font-bold leading-none tracking-[-0.04em]">{BRAND.name.toLowerCase()}</span>
              <span className="mt-0.5 block text-[10.5px] leading-none text-ink-3">Growth OS for D2C</span>
            </span>
          )}
        </Link>
        {!collapsed && (
          <button onClick={toggle} aria-label="Collapse sidebar" title="Collapse  [" className="ml-auto grid size-7 place-items-center rounded-md text-ink-3 transition-colors hover:bg-[color-mix(in_oklab,var(--text)_6%,transparent)] hover:text-ink">
            <PanelLeftClose className="size-4" />
          </button>
        )}
      </div>

      <nav aria-label="Main" className="no-scrollbar flex-1 overflow-y-auto px-2.5 py-3">
        {collapsed && (
          <button onClick={toggle} aria-label="Expand sidebar" className="mb-2 grid h-8 w-full place-items-center rounded-md text-ink-3 hover:bg-[color-mix(in_oklab,var(--text)_6%,transparent)] hover:text-ink">
            <PanelLeftOpen className="size-4" />
          </button>
        )}
        {GROUPS.filter((g) => g.id !== 'workspace').map((g, gi) => (
          <div key={g.id} className={gi ? 'mt-4' : undefined}>
            {!collapsed && g.id !== 'home' && (
              <p className="px-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-4">{g.label}</p>
            )}
            {collapsed && gi > 0 && <div className="mx-2 mb-2 h-px bg-line" />}
            <ul className="flex flex-col gap-px">
              {g.views.map((v) => {
                const on = active?.href === v.href;
                const Icon = v.icon;
                const badge = badges?.[v.href];
                return (
                  <li key={v.href}>
                    <Link
                      href={v.href}
                      aria-current={on ? 'page' : undefined}
                      title={collapsed ? v.label : undefined}
                      className={cx(
                        'group relative flex h-8 items-center gap-2.5 rounded-md text-[13px] transition-colors duration-[120ms]',
                        collapsed ? 'justify-center' : 'px-2.5',
                        on ? 'nav-on font-semibold text-ink' : 'text-ink-2 hover:bg-[color-mix(in_oklab,var(--text)_5%,transparent)] hover:text-ink',
                      )}
                    >
                      <Icon className="size-[17px] shrink-0" strokeWidth={on ? 1.9 : 1.7} />
                      {!collapsed && <span className="flex-1 truncate">{v.label}</span>}
                      {!collapsed && badge ? (
                        <span className="num grid h-[18px] min-w-[18px] place-items-center rounded-full bg-hit px-1 text-[10.5px] font-semibold text-[var(--marker-ink)]">{badge}</span>
                      ) : null}
                      {!collapsed && !badge && v.key && (
                        <kbd className="hidden font-mono text-[10px] text-ink-4 group-hover:inline">G {v.key.toUpperCase()}</kbd>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-line p-2.5">
        <div className="relative">
          <button
            onClick={() => setMenu((m) => !m)}
            className={cx('flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-[color-mix(in_oklab,var(--text)_5%,transparent)]', collapsed && 'justify-center')}
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-surface text-[11px] font-semibold text-ink-2 shadow-sm ring-1 ring-line">{initials}</span>
            {!collapsed && (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium">{workspaceName}</span>
                  <span className="block truncate text-[11.5px] text-ink-3">{userName ?? userEmail}</span>
                </span>
                <ChevronsUpDown className="size-3.5 text-ink-3" />
              </>
            )}
          </button>
          {menu && (
            <>
              <button aria-label="Close menu" className="fixed inset-0 z-40 cursor-default" onClick={() => setMenu(false)} />
              <div className="palette-in absolute bottom-[calc(100%+6px)] left-0 z-50 w-60 rounded-xl bg-surface p-1.5 shadow-pop ring-1 ring-line">
                <div className="px-2.5 py-2">
                  <p className="truncate text-[13px] font-medium">{userName ?? userEmail}</p>
                  <p className="truncate text-[12px] text-ink-3">{userEmail} · <span className="capitalize">{role}</span></p>
                </div>
                <div className="my-1 h-px bg-line" />
                <MenuLink href="/app/integrations" icon={G.Integrations} label="Integrations" onClick={() => setMenu(false)} />
                <MenuLink href="/app/settings?tab=team" icon={G.Customers} label="Team" onClick={() => setMenu(false)} />
                <MenuLink href="/app/settings" icon={G.Settings} label="Settings" onClick={() => setMenu(false)} />
                <div className="my-1 h-px bg-line" />
                <form action="/api/auth/logout" method="post">
                  <button className="flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink">
                    <LogOut className="size-3.5" /> Sign out
                  </button>
                </form>
              </div>
            </>
          )}
        </div>
        {!collapsed && (
          <div className="mt-1 flex gap-px">
            {GROUPS.find((g) => g.id === 'workspace')!.views.map((v) => {
              const Icon = v.icon;
              const on = active?.href === v.href;
              return (
                <Link key={v.href} href={v.href} className={cx('flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md text-[12.5px] transition-colors', on ? 'nav-on font-semibold text-ink' : 'text-ink-3 hover:bg-[color-mix(in_oklab,var(--text)_5%,transparent)] hover:text-ink')}>
                  <Icon className="size-3.5" /> {v.label}
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}

function MenuLink({ href, icon: Icon, label, onClick }: { href: string; icon: IconType; label: string; onClick: () => void }) {
  return (
    <Link href={href} onClick={onClick} className="flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink">
      <Icon className="size-3.5" /> {label}
    </Link>
  );
}
