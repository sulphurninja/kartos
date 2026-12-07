'use client';

import { Plus } from 'lucide-react';
import { ActionForm, Dialog, Field, Input, SubmitButton, btnClass } from '@/components/ui/forms';
import { addCompetitor, updateCompetitor } from './actions';

/** "Add competitor": store URL is checked for a Shopify product feed before saving. */
export function AddCompetitor({ disabled, primary = true }: { disabled?: boolean; primary?: boolean }) {
  return (
    <Dialog
      title="Track a competitor"
      description="Any Shopify store. We read its public product feed every 6 hours: no login, nothing installed on their side. You can track their Meta ads from their page once it’s added."
      trigger={<button type="button" disabled={disabled} className={btnClass(primary ? 'primary' : 'secondary', 'md')}><Plus className="size-3.5" />Add competitor</button>}
    >
      {(close) => (
        <ActionForm action={addCompetitor} onDone={(r) => r.ok && close()} className="flex flex-col gap-4">
          <Field label="Store address" htmlFor="c-url" hint="Their website, e.g. brand.in or brand.myshopify.com">
            <Input id="c-url" name="url" placeholder="https://www.brand.in" required autoFocus autoComplete="off" />
          </Field>
          <Field label="Name (optional)" htmlFor="c-name" hint="Defaults to the domain">
            <Input id="c-name" name="name" placeholder="Brand" autoComplete="off" />
          </Field>
          <div><SubmitButton>Check and start tracking</SubmitButton></div>
        </ActionForm>
      )}
    </Dialog>
  );
}

export function EditCompetitor({ id, name, metaPage }: { id: string; name: string; metaPage?: string }) {
  return (
    <Dialog title={`Edit ${name}`} trigger={<button type="button" className={btnClass('ghost', 'sm')}>Edit</button>}>
      {(close) => (
        <ActionForm action={updateCompetitor.bind(null, id)} onDone={(r) => r.ok && close()} className="flex flex-col gap-4">
          <Field label="Name" htmlFor="e-name"><Input id="e-name" name="name" defaultValue={name} required /></Field>
          <div><SubmitButton>Save</SubmitButton></div>
        </ActionForm>
      )}
    </Dialog>
  );
}
