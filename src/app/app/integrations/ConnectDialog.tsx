'use client';

import type { IntegrationInfo } from '@/lib/integrations/catalog';
import { ActionForm, ActionButton, CopyField, Dialog, Field, Input, SubmitButton, btnClass } from '@/components/ui/forms';
import { connectIntegration, disconnect, rotateUrl } from './actions';

export interface CardState {
  connected: boolean;
  secretsSet: string[];
  config: Record<string, unknown>;
  inboundUrl?: string;
  lastEventAt?: string;
  eventsReceived: number;
  /** Last inbound payload and what happened to it. Admins only: it holds shopper details. */
  lastDelivery?: { at: string; saved: number; skipped: string[]; json: string };
}

const INBOUND_HELP: Record<string, React.ReactNode> = {
  gokwik: (
    <ol className="list-decimal space-y-1 pl-4">
      <li>In GoKwik, open Kwik Checkout → Settings → Integrations → Webhooks.</li>
      <li>Turn on <b>Abandoned Cart Webhooks</b>, paste this URL and pick the trigger <b>Address Added</b>.</li>
      <li>If you are on the older checkout, email this URL to your GoKwik account manager instead. Activation can take 24 to 48 hours.</li>
      <li>GoKwik’s webhook can’t run alongside <b>Send Abandoned Checkouts to Shopify</b>. Use one or the other. With that option on, carts reach Kartos through Shopify instead.</li>
      <li>Turn off GoKwik’s own cart-recovery WhatsApp messages, or shoppers will get two nudges for the same cart.</li>
    </ol>
  ),
  zaptick: <p>In Zaptick → Developer → Webhooks, add this URL with the <b>message.*</b> status events, <b>message.button_click</b> and <b>customer.message</b>. Use the same signing secret you pasted above, so replies like “Confirm order” are verified.</p>,
  shiprocket: <p>In Shiprocket → Settings → API → Webhooks, paste this URL as the tracking webhook. Delivered and RTO statuses then update orders here automatically.</p>,
};

/** Connect / manage one integration. Secrets are never sent back to the browser. */
export function ConnectDialog({ info, state, canAdmin }: { info: IntegrationInfo; state: CardState; canAdmin: boolean }) {
  const label = state.connected ? 'Manage' : 'Connect';
  return (
    <Dialog
      side
      title={state.connected ? `${info.name} settings` : `Connect ${info.name}`}
      description={info.summary}
      trigger={<button type="button" className={btnClass(state.connected ? 'secondary' : 'primary', 'sm')}>{label}</button>}
    >
      <div className="flex flex-col gap-6">
        {!canAdmin && <p className="rounded-lg bg-warning-bg px-3 py-2 text-[12.5px] text-warning-text">Only workspace admins can change integrations.</p>}

        <ActionForm action={connectIntegration.bind(null, info.id)} className="flex flex-col gap-4">
          {info.fields.map((f) => {
            const isSet = f.secret && state.secretsSet.includes(f.key);
            return (
              <Field key={f.key} label={`${f.label}${f.optional ? ' (optional)' : ''}`} hint={f.help} htmlFor={`f-${f.key}`}>
                <Input
                  id={`f-${f.key}`}
                  name={f.key}
                  type={f.secret ? 'password' : 'text'}
                  autoComplete="off"
                  placeholder={isSet ? '•••••••• saved. Leave blank to keep.' : f.placeholder}
                  defaultValue={f.secret ? '' : String(state.config[f.key] ?? '')}
                  disabled={!canAdmin}
                />
              </Field>
            );
          })}
          {info.fields.length === 0 && !state.connected && (
            <p className="text-[13px] text-ink-2">Nothing to paste. Turning this on creates a private webhook URL for your workspace.</p>
          )}
          {canAdmin && (
            <div className="flex items-center gap-2">
              <SubmitButton>{state.connected ? 'Save and re-check' : info.fields.length ? 'Connect and verify' : 'Create webhook URL'}</SubmitButton>
              {typeof state.config.summary === 'string' && state.connected && <span className="text-[12.5px] text-success-text">{state.config.summary}</span>}
            </div>
          )}
        </ActionForm>

        {info.inbound && state.inboundUrl && (
          <div className="flex flex-col gap-3 border-t border-line pt-5">
            <CopyField label="Your webhook URL" value={state.inboundUrl} />
            <div className="text-[12.5px] leading-relaxed text-ink-2 [&_b]:font-semibold [&_b]:text-ink">{INBOUND_HELP[info.id]}</div>
            <p className="text-[12px] text-ink-3">
              {state.eventsReceived ? `${state.eventsReceived.toLocaleString('en-IN')} events received${state.lastEventAt ? `, last ${new Date(state.lastEventAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}.` : 'No events received yet.'}
              {' '}Keep this URL private: anyone with it can post events to your workspace.
            </p>
            {canAdmin && state.lastDelivery && (
              <div className="rounded-xl bg-surface-2 p-3.5 ring-1 ring-line">
                <p className="text-[12.5px] font-medium text-ink">
                  Last delivery · {new Date(state.lastDelivery.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                </p>
                <p className={state.lastDelivery.saved ? 'mt-0.5 text-[12.5px] text-success-text' : 'mt-0.5 text-[12.5px] text-warning-text'}>
                  {state.lastDelivery.saved ? `${state.lastDelivery.saved} cart${state.lastDelivery.saved === 1 ? '' : 's'} saved` : 'Nothing saved'}
                  {state.lastDelivery.skipped.length > 0 && ` · skipped: ${state.lastDelivery.skipped.join('; ')}`}
                </p>
                <details className="mt-2">
                  <summary className="cursor-pointer text-[12px] text-ink-3 hover:text-ink">Show the raw payload</summary>
                  <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-surface p-3 font-mono text-[11px] leading-relaxed text-ink-2 ring-1 ring-line">{state.lastDelivery.json}</pre>
                </details>
              </div>
            )}
            {canAdmin && <div><ActionButton action={rotateUrl.bind(null, info.id)} confirm="The current URL will stop working immediately. Continue?">Generate a new URL</ActionButton></div>}
          </div>
        )}

        {state.connected && canAdmin && (
          <div className="border-t border-line pt-5">
            <ActionForm action={() => disconnect(info.id)} confirm={`Disconnect ${info.name}? Stored keys are deleted.`}>
              <SubmitButton variant="danger" size="sm">Disconnect {info.name}</SubmitButton>
            </ActionForm>
          </div>
        )}
      </div>
    </Dialog>
  );
}
