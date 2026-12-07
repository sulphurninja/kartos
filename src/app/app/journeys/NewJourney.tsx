'use client';

import { Plus } from 'lucide-react';
import { ActionForm, Dialog, Field, Input, Select, SubmitButton, btnClass } from '@/components/ui/forms';
import { TRIGGER_INFO, TRIGGER_ORDER } from '@/lib/automation/catalog';
import { createJourney } from './actions';

export function NewJourney({ disabled }: { disabled?: boolean }) {
  if (disabled) {
    return <button type="button" disabled className={btnClass('primary', 'md')} title="Viewers can't create journeys"><Plus className="size-3.5" />New journey</button>;
  }
  return (
    <Dialog
      title="New journey"
      description="Start blank. You'll pick templates and timing in the builder."
      trigger={<button type="button" className={btnClass('primary', 'md')}><Plus className="size-3.5" />New journey</button>}
    >
      <ActionForm action={createJourney} className="flex flex-col gap-4">
        <Field label="Name" htmlFor="nj-name">
          <Input id="nj-name" name="name" required maxLength={80} placeholder="e.g. Post-delivery cross-sell" autoFocus />
        </Field>
        <Field label="Starts when" htmlFor="nj-trigger">
          <Select id="nj-trigger" name="trigger" options={TRIGGER_ORDER.map((t) => ({ value: t, label: `${TRIGGER_INFO[t].label}: ${TRIGGER_INFO[t].sentence}` }))} />
        </Field>
        <div className="flex justify-end"><SubmitButton>Create and open builder</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}
