import { redirect } from 'next/navigation';
import { Logo } from '@/components/brand/Logo';
import { AgentStory } from '@/components/story/AgentStory';
import { Marker } from '@/components/story/Hand';
import { getSession } from '@/lib/session';
import { safeNext } from '@/lib/auth/oauth';

export const metadata = { title: 'Sign in' };

const ERRORS: Record<string, string> = {
  google_not_configured: 'Google sign-in is not set up yet.',
  zaptick_not_configured: 'Login with Zaptick is not set up yet.',
  google_denied: 'Google sign-in was cancelled.',
  zaptick_denied: 'Zaptick sign-in was cancelled.',
  invalid_state: 'That sign-in link expired. Please try again.',
  email_not_verified: 'We could not verify your email address.',
  google_token_failed: 'Google sign-in failed. Please try again.',
  google_profile_failed: 'Google sign-in failed. Please try again.',
  zaptick_token_failed: 'Zaptick sign-in failed. Please try again.',
  server_error: 'Something went wrong on our side. Please try again.',
  bad_password: 'That email and password do not match.',
  too_many: 'Too many attempts. Wait 15 minutes and try again.',
  password_off: 'Password sign-in is not turned on.',
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const { error, next } = await searchParams;
  if (await getSession()) redirect(safeNext(next));

  const nextQuery = next ? `?next=${encodeURIComponent(safeNext(next))}` : '';
  const message = error ? (ERRORS[error] ?? 'Sign-in failed. Please try again.') : null;

  return (
    <main className="grid min-h-screen lg:grid-cols-[minmax(440px,1fr)_1.15fr]">
      {/* ── Form ───────────────────────────────────────────── */}
      <section className="flex flex-col px-6 py-8 sm:px-12">
        <Logo size={22} />

        <div className="my-auto w-full max-w-[400px] py-16">
          <h1 className="rise font-display text-[54px] font-extrabold leading-[0.98] tracking-[-0.05em]">
            Find them.
            <br />
            Win them.
            <br />
            <Marker delay={500}>Keep them.</Marker>
          </h1>
          <p className="rise rise-1 mt-6 max-w-[340px] text-[16px] leading-relaxed text-ink-2">
            Your whole D2C funnel. <span className="font-semibold text-ink">One platform, one agent</span>, and you
            stay in charge.
          </p>

          {message && (
            <p role="alert" className="mt-6 flex items-center gap-2 rounded-md bg-danger-bg px-3 py-2.5 text-[13px] text-danger">
              <span className="size-1.5 shrink-0 rounded-full bg-danger" />
              {message}
            </p>
          )}

          <div className="rise rise-2 mt-9 flex flex-col gap-2.5">
            <a
              href={`/api/auth/google${nextQuery}`}
              className="group flex h-11 items-center gap-3 rounded-lg bg-surface px-4 text-[14px] font-medium shadow-card ring-1 ring-line-strong transition-all duration-200 hover:-translate-y-px hover:shadow-pop"
            >
              <GoogleMark />
              Continue with Google
              <Arrow />
            </a>
            <a
              href={`/api/auth/zaptick${nextQuery}`}
              className="group flex h-11 items-center gap-3 rounded-lg bg-brand px-4 text-[14px] font-medium text-brand-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_1px_2px_rgba(0,0,0,0.15)] transition-all duration-200 hover:-translate-y-px hover:bg-brand-hover"
            >
              <ZaptickMark />
              Login with Zaptick
              <Arrow />
            </a>
          </div>
          <p className="rise rise-3 mt-4 text-[12.5px] leading-relaxed text-ink-3">
            On Zaptick already? Your WhatsApp, email and voice come with you.
          </p>

          {process.env.PASSWORD_LOGIN === '1' && (
            <form method="post" action="/api/auth/password" className="rise rise-3 mt-7 flex flex-col gap-2.5 border-t border-line pt-6">
              <p className="text-[12px] font-medium text-ink-3">Or sign in with the email and password you were given</p>
              <input type="hidden" name="next" value={safeNext(next)} />
              <input name="email" type="email" required autoComplete="username" placeholder="Email" className="h-11 rounded-lg bg-surface px-3.5 text-[14px] shadow-card ring-1 ring-line-strong outline-none focus:ring-2 focus:ring-[var(--lime)]" />
              <input name="password" type="password" required autoComplete="current-password" placeholder="Password" className="h-11 rounded-lg bg-surface px-3.5 text-[14px] shadow-card ring-1 ring-line-strong outline-none focus:ring-2 focus:ring-[var(--lime)]" />
              <button type="submit" className="h-11 rounded-lg bg-surface-2 text-[14px] font-semibold ring-1 ring-line-strong transition-colors hover:bg-surface">Sign in</button>
            </form>
          )}
        </div>

        <p className="text-[12px] text-ink-4">By continuing you agree to the Terms and the Privacy Policy.</p>
      </section>

      {/* ── Watch your agent work: one shopper, the whole funnel ── */}
      <section className="panel relative hidden items-center justify-center overflow-hidden border-l border-line px-10 lg:flex">
        <div aria-hidden className="panel-dots absolute inset-0 opacity-50" />
        <div
          aria-hidden
          className="absolute -right-48 -top-48 size-[620px] rounded-full opacity-[0.18] blur-3xl"
          style={{ background: 'radial-gradient(circle, var(--hit), transparent 62%)' }}
        />
        <div className="rise relative w-full max-w-[540px]">
          <AgentStory />
        </div>
      </section>
    </main>
  );
}

function Arrow() {
  return (
    <svg viewBox="0 0 16 16" className="ml-auto size-3.5 opacity-50 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:opacity-90" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 8h10M9 4l4 4-4 4" />
    </svg>
  );
}

function ZaptickMark() {
  return (
    <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden>
      <path d="M9.2 1.5 3.5 9h3.8l-.9 5.5L12.5 7H8.6z" />
    </svg>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-4" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4 7.1-10 7.1-17.5z" />
      <path fill="#FBBC05" d="M10.5 28.7c-.5-1.5-.8-3.1-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}
