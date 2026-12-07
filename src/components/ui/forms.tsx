'use client';

/**
 * Client form kit. Every mutation in the app is a server action returning
 * ActionResult; <ActionForm> runs it, shows pending state on its submit
 * button, toasts the result and refreshes server data.
 */
import { createContext, useContext, useEffect, useRef, useState, useTransition } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { Loader2, X } from 'lucide-react';
import { toast } from './toast';
import { cx } from './kit';

export type ActionResult<T = unknown> = { ok: true; message?: string; data?: T } | { ok: false; error: string };

const PendingCtx = createContext(false);

const BTN = {
  base: 'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition-[background,box-shadow,color,opacity] duration-[120ms] disabled:pointer-events-none disabled:opacity-50',
  primary: 'bg-brand text-brand-fg shadow-[var(--shadow-sm)] hover:bg-brand-hover',
  secondary: 'bg-surface text-ink shadow-[var(--shadow-sm)] ring-1 ring-line-strong hover:bg-surface-2',
  ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink',
  danger: 'bg-surface text-danger shadow-[var(--shadow-sm)] ring-1 ring-line-strong hover:bg-danger-bg',
  sm: 'h-7 px-2.5 text-[12.5px]',
  md: 'h-8 px-3 text-[13px]',
  lg: 'h-9 px-3.5 text-[13.5px]',
};
export type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export const btnClass = (variant: BtnVariant = 'secondary', size: 'sm' | 'md' | 'lg' = 'md', className?: string) =>
  cx(BTN.base, BTN[variant], BTN[size], className);

/** Submit button that shows a spinner while its form's action runs. */
export function SubmitButton({ children, variant = 'primary', size = 'md', className, name, value, disabled }: {
  children: React.ReactNode; variant?: BtnVariant; size?: 'sm' | 'md' | 'lg'; className?: string; name?: string; value?: string; disabled?: boolean;
}) {
  const pending = useContext(PendingCtx);
  return (
    <button type="submit" name={name} value={value} disabled={pending || disabled} className={btnClass(variant, size, className)}>
      {pending && <Loader2 className="size-3.5 animate-spin" />}
      {children}
    </button>
  );
}

/**
 * <form> bound to a server action. `onDone` runs after success (close a
 * dialog, reset). Set `confirm` to ask first for destructive actions.
 */
export function ActionForm({
  action, children, className, onDone, confirm: confirmText, resetOnSuccess, successMessage, refresh = true,
}: {
  action: (fd: FormData) => Promise<ActionResult<unknown> | void>;
  children: React.ReactNode;
  className?: string;
  onDone?: (r: ActionResult<unknown>) => void;
  confirm?: string;
  resetOnSuccess?: boolean;
  successMessage?: string;
  refresh?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const ref = useRef<HTMLFormElement>(null);
  return (
    <PendingCtx.Provider value={pending}>
      <form
        ref={ref}
        className={className}
        onSubmit={(e) => {
          e.preventDefault();
          if (confirmText && !window.confirm(confirmText)) return;
          const fd = new FormData(e.currentTarget);
          const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
          if (submitter?.name) fd.set(submitter.name, submitter.value);
          start(async () => {
            const r = (await action(fd)) ?? { ok: true as const };
            if (r.ok) {
              const msg = r.message ?? successMessage;
              if (msg) toast(msg);
              if (resetOnSuccess) ref.current?.reset();
              if (refresh) router.refresh();
            } else {
              toast.error(r.error);
            }
            onDone?.(r);
          });
        }}
      >
        {children}
      </form>
    </PendingCtx.Provider>
  );
}

/** A one-button form: e.g. <ActionButton action={pause.bind(null, id)}>Pause</ActionButton>. */
export function ActionButton({ action, children, variant = 'secondary', size = 'sm', confirm, successMessage, className }: {
  action: () => Promise<ActionResult<unknown> | void>; children: React.ReactNode; variant?: BtnVariant; size?: 'sm' | 'md' | 'lg'; confirm?: string; successMessage?: string; className?: string;
}) {
  return (
    <ActionForm action={() => action()} confirm={confirm} successMessage={successMessage} className="contents">
      <SubmitButton variant={variant} size={size} className={className}>{children}</SubmitButton>
    </ActionForm>
  );
}

/* ── Fields ─────────────────────────────────────────────────── */

export const inputClass =
  'h-9 w-full rounded-lg bg-surface px-3 text-[13.5px] text-ink shadow-[var(--shadow-sm)] ring-1 ring-line-strong outline-none transition-shadow placeholder:text-ink-4 focus:ring-2 focus:ring-brand focus-visible:outline-none disabled:opacity-60';

export function Field({ label, hint, children, className, htmlFor }: { label: string; hint?: React.ReactNode; children: React.ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={htmlFor} className="text-[12.5px] font-medium text-ink-2">{label}</label>
      {children}
      {hint && <p className="text-[12px] leading-snug text-ink-3">{hint}</p>}
    </div>
  );
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputClass, props.className)} />;
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={3} {...props} className={cx(inputClass, 'h-auto py-2 leading-relaxed', props.className)} />;
}

export function Select({ options, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & { options: Array<{ value: string; label: string } | string> }) {
  return (
    <select {...props} className={cx(inputClass, 'appearance-none bg-[length:14px] bg-[right_10px_center] bg-no-repeat pr-8', props.className)}
      style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238e8b85' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")", ...props.style }}>
      {options.map((o) => typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

/**
 * A real switch. Uncontrolled inside forms (posts "on" when checked), or
 * pass `onChange` for instant toggles.
 */
export function Switch({ name, defaultChecked, checked, onChange, disabled, label }: {
  name?: string; defaultChecked?: boolean; checked?: boolean; onChange?: (v: boolean) => void; disabled?: boolean; label?: string;
}) {
  const [own, setOwn] = useState(!!defaultChecked);
  const on = checked ?? own;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => { const v = !on; setOwn(v); onChange?.(v); }}
      className={cx('relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-50', on ? 'bg-brand' : 'bg-line-strong')}
    >
      {name && <input type="hidden" name={name} value={on ? 'on' : ''} />}
      <span className={cx('absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition-transform duration-200 ease-[var(--ease)]', on ? 'translate-x-[18px]' : 'translate-x-0.5')} />
    </button>
  );
}

/** Switch that saves itself through a server action the moment it flips. */
export function AutoSwitch({ action, defaultChecked, label, disabled }: { action: (on: boolean) => Promise<ActionResult<unknown> | void>; defaultChecked: boolean; label?: string; disabled?: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(defaultChecked);
  const [pending, start] = useTransition();
  return (
    <Switch
      checked={on}
      label={label}
      disabled={pending || disabled}
      onChange={(v) => {
        setOn(v);
        start(async () => {
          const r = (await action(v)) ?? { ok: true as const };
          if (!r.ok) { setOn(!v); toast.error(r.error); } else { if (r.message) toast(r.message); router.refresh(); }
        });
      }}
    />
  );
}

/* ── Dialogs ────────────────────────────────────────────────── */

const DialogCtx = createContext<() => void>(() => {});
/** Close the surrounding dialog (e.g. from ActionForm onDone). */
export const useCloseDialog = () => useContext(DialogCtx);

/**
 * Modal dialog with its own trigger. Children can be a function receiving
 * `close`. `side` renders it as a right-hand sheet for long forms.
 */
export function Dialog({ trigger, title, description, children, side, wide, defaultOpen }: {
  trigger: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
  side?: boolean;
  wide?: boolean;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(!!defaultOpen);
  const close = () => setOpen(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <>
      <span className="contents" onClick={() => setOpen(true)}>{trigger}</span>
      {open && typeof document !== 'undefined' && createPortal(
        <DialogCtx.Provider value={close}>
          <div role="dialog" aria-modal aria-label={title} className={cx('fixed inset-0 z-50 flex', side ? 'justify-end' : 'items-start justify-center overflow-y-auto px-4 py-[8vh]')}>
            <button aria-label="Close" onClick={close} className="palette-scrim fixed inset-0 bg-ink/25 backdrop-blur-[2px]" />
            <div className={cx(
              'relative flex flex-col bg-surface shadow-pop ring-1 ring-line',
              side ? 'drawer-in h-full w-full max-w-[560px]' : cx('palette-in w-full rounded-2xl', wide ? 'max-w-[760px]' : 'max-w-[520px]'),
            )}>
              <div className="flex items-start gap-3 border-b border-line px-5 py-4">
                <div className="min-w-0 flex-1">
                  <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
                  {description && <p className="mt-0.5 text-[12.5px] leading-snug text-ink-3">{description}</p>}
                </div>
                <button onClick={close} aria-label="Close" className="grid size-7 place-items-center rounded-md text-ink-3 hover:bg-surface-2 hover:text-ink"><X className="size-4" /></button>
              </div>
              <div className={cx('p-5', side && 'flex-1 overflow-y-auto')}>{typeof children === 'function' ? children(close) : children}</div>
            </div>
          </div>
        </DialogCtx.Provider>,
        document.body,
      )}
    </>
  );
}

/** Copy-to-clipboard field for webhook URLs, snippets and keys. */
export function CopyField({ value, label, mono = true, multiline }: { value: string; label?: string; mono?: boolean; multiline?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      {label && <span className="text-[12.5px] font-medium text-ink-2">{label}</span>}
      <div className="flex items-stretch gap-2">
        {multiline
          ? <pre className={cx('max-h-56 flex-1 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-sunken px-3 py-2 text-[12px] ring-1 ring-line', mono && 'font-mono')}>{value}</pre>
          : <code className={cx('flex h-9 flex-1 items-center overflow-x-auto whitespace-nowrap rounded-lg bg-sunken px-3 text-[12.5px] ring-1 ring-line', mono && 'font-mono')}>{value}</code>}
        <button
          type="button"
          onClick={async () => { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
          className={btnClass('secondary', 'lg', 'shrink-0 self-start')}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}
