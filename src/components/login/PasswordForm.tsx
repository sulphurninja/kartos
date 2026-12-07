'use client';

import { useState } from 'react';
import { Eye, EyeOff, Loader2, Lock, Mail } from 'lucide-react';

/** Email + password sign-in for accounts an admin created. Posts to /api/auth/password. */
export function PasswordForm({ next }: { next: string }) {
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const field = 'peer h-11 w-full rounded-lg bg-surface pl-10 pr-3.5 text-[14px] shadow-card ring-1 ring-line-strong outline-none transition-shadow placeholder:text-ink-4 focus:ring-2 focus:ring-[var(--hit)]';
  return (
    <form method="post" action="/api/auth/password" onSubmit={() => setBusy(true)} className="flex flex-col gap-3">
      <input type="hidden" name="next" value={next} />
      <label className="flex flex-col gap-1.5">
        <span className="text-[12.5px] font-medium text-ink-2">Email</span>
        <span className="relative">
          <input name="email" type="email" required autoComplete="username" placeholder="you@brand.com" className={field} />
          <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3 peer-focus:text-ink" />
        </span>
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-[12.5px] font-medium text-ink-2">Password</span>
        <span className="relative">
          <input name="password" type={show ? 'text' : 'password'} required autoComplete="current-password" placeholder="••••••••••" className={`${field} pr-11`} />
          <Lock className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3 peer-focus:text-ink" />
          <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-ink-3 hover:bg-surface-2 hover:text-ink">
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </span>
      </label>
      <button type="submit" disabled={busy} className="mt-1 flex h-11 items-center justify-center gap-2 rounded-lg bg-ink text-[14px] font-semibold text-canvas transition-all hover:-translate-y-px hover:shadow-pop disabled:translate-y-0 disabled:opacity-70">
        {busy && <Loader2 className="size-4 animate-spin" />}Sign in
      </button>
    </form>
  );
}
