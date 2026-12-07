'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { ActionForm, Dialog, Field, Input, Select, SubmitButton, Switch, btnClass } from '@/components/ui/forms';
import { createOffer } from './actions';

const KINDS = [
  { value: 'percent', label: 'Percentage off' },
  { value: 'fixed', label: 'Fixed amount off (₹)' },
  { value: 'free_shipping', label: 'Free shipping' },
];
const PURPOSES = [
  { value: 'general', label: 'General' },
  { value: 'recovery', label: 'Cart recovery' },
  { value: 'winback', label: 'Win-back' },
  { value: 'prepaid', label: 'Prepaid nudge (COD → UPI)' },
  { value: 'loyalty', label: 'Loyalty reward' },
];

export function CreateOffer({ shop, maxDiscountPct, primary = true }: { shop: string; maxDiscountPct: number; primary?: boolean }) {
  const [kind, setKind] = useState('percent');
  const [purpose, setPurpose] = useState('general');
  return (
    <Dialog
      side
      title="New discount code"
      description={`Created in ${shop} right away. Shoppers can use it as soon as it starts.`}
      trigger={<button type="button" className={btnClass(primary ? 'primary' : 'secondary', 'md')}><Plus className="size-3.5" />New offer</button>}
    >
      {(close) => (
        <ActionForm action={createOffer} onDone={(r) => r.ok && close()} className="flex flex-col gap-4">
          <Field label="Code" htmlFor="o-code" hint="Leave blank to generate one, e.g. RECOVERY-7KQ2MX. Letters, numbers and dashes.">
            <Input id="o-code" name="code" placeholder="DIWALI10" autoComplete="off" className="uppercase" maxLength={40} />
          </Field>
          <Field label="Title (optional)" htmlFor="o-title" hint="Shown in Shopify admin and at checkout.">
            <Input id="o-title" name="title" placeholder="Diwali 10% off" maxLength={255} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Type" htmlFor="o-kind">
              <Select id="o-kind" name="kind" options={KINDS} value={kind} onChange={(e) => setKind(e.target.value)} />
            </Field>
            {kind !== 'free_shipping' && (
              <Field label={kind === 'percent' ? 'Percent off' : 'Rupees off'} htmlFor="o-value"
                hint={kind === 'percent' && purpose === 'recovery' ? `Your recovery limit is ${maxDiscountPct}%.` : undefined}>
                <Input id="o-value" name="value" type="number" required min={1} max={kind === 'percent' ? 100 : undefined} step={kind === 'percent' ? 1 : 0.01} />
              </Field>
            )}
          </div>
          <Field label="Purpose" htmlFor="o-purpose" hint="Groups offers on this page and in reports.">
            <Select id="o-purpose" name="purpose" options={PURPOSES} value={purpose} onChange={(e) => setPurpose(e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Minimum order (₹, optional)" htmlFor="o-min">
              <Input id="o-min" name="minSubtotal" type="number" min={0} step={1} />
            </Field>
            <Field label="Total uses (optional)" htmlFor="o-limit" hint="Blank = unlimited.">
              <Input id="o-limit" name="usageLimit" type="number" min={1} step={1} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Starts (optional)" htmlFor="o-start" hint="Blank = now.">
              <Input id="o-start" name="startsAt" type="date" />
            </Field>
            <Field label="Ends (optional)" htmlFor="o-end" hint="Ends at midnight IST.">
              <Input id="o-end" name="endsAt" type="date" />
            </Field>
          </div>
          <label className="flex items-center justify-between gap-4 rounded-lg p-3 ring-1 ring-line">
            <span><span className="block text-[13px] font-medium">One use per customer</span><span className="block text-[12px] text-ink-3">Shopify checks this by email or phone.</span></span>
            <Switch name="oncePerCustomer" defaultChecked label="One use per customer" />
          </label>
          <div><SubmitButton>Create in Shopify</SubmitButton></div>
        </ActionForm>
      )}
    </Dialog>
  );
}
