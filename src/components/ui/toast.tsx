'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';

/**
 * Tiny toast system. Call `toast('Saved')` or `toast.error('…')` from any
 * client component; the <Toaster/> in the app layout renders them.
 */
type T = { id: number; text: string; tone: 'ok' | 'err' };
const listeners = new Set<(t: T) => void>();
let seq = 0;

export function toast(text: string) { const t: T = { id: ++seq, text, tone: 'ok' }; listeners.forEach((l) => l(t)); }
toast.error = (text: string) => { const t: T = { id: ++seq, text, tone: 'err' }; listeners.forEach((l) => l(t)); };

export function Toaster() {
  const [items, setItems] = useState<T[]>([]);
  useEffect(() => {
    const on = (t: T) => {
      setItems((xs) => [...xs.slice(-3), t]);
      setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== t.id)), t.tone === 'err' ? 6000 : 3200);
    };
    listeners.add(on);
    return () => { listeners.delete(on); };
  }, []);
  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-5 right-5 z-[60] flex flex-col items-end gap-2">
      {items.map((t) => (
        <div key={t.id} className="move-toast pointer-events-auto flex max-w-[420px] items-start gap-2.5 rounded-xl bg-ink px-3.5 py-2.5 text-[13px] text-canvas shadow-pop">
          {t.tone === 'ok' ? <CheckCircle2 className="mt-px size-4 shrink-0 text-hit" /> : <XCircle className="mt-px size-4 shrink-0 text-danger" />}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}
