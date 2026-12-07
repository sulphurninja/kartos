'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ActionForm, Dialog, Field, SubmitButton, Textarea, btnClass } from '@/components/ui/forms';
import { saveBrandVoice } from './actions';

/** Copy one variant (or field) to the clipboard. */
export function CopyText({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1400); }}
      className={btnClass('ghost', 'sm')}
    >
      {done ? 'Copied' : label}
    </button>
  );
}

/** While images or videos are generating, refresh the server data every few seconds. */
export function AutoRefresh({ active, everyMs = 8000 }: { active: boolean; everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), everyMs);
    return () => clearInterval(t);
  }, [active, everyMs, router]);
  return null;
}

export function BrandVoiceForm({ voice, audience, usp, editable }: { voice?: string; audience?: string; usp?: string; editable: boolean }) {
  return (
    <Dialog
      title="Brand voice"
      description="Every piece of copy and every image prompt uses this."
      trigger={<button type="button" className={btnClass('secondary', 'sm')}>{voice || audience ? 'Edit' : 'Set up'}</button>}
    >
      {(close) => (
        <ActionForm action={saveBrandVoice} onDone={(r) => r.ok && close()} className="flex flex-col gap-4">
          <Field label="Voice" htmlFor="b-voice" hint="How you sound, in a few words">
            <Textarea id="b-voice" name="voice" rows={2} defaultValue={voice} placeholder="Warm, witty, a little desi. Talks like a friend, never preachy." disabled={!editable} />
          </Field>
          <Field label="Audience" htmlFor="b-aud">
            <Textarea id="b-aud" name="audience" rows={2} defaultValue={audience} placeholder="Women 22–35 in metros and tier-2 cities, first-time skincare buyers" disabled={!editable} />
          </Field>
          <Field label="What makes you different" htmlFor="b-usp">
            <Textarea id="b-usp" name="usp" rows={2} defaultValue={usp} placeholder="Ayurvedic actives, dermat-tested, made in Kerala" disabled={!editable} />
          </Field>
          {editable && <div><SubmitButton>Save brand voice</SubmitButton></div>}
        </ActionForm>
      )}
    </Dialog>
  );
}
