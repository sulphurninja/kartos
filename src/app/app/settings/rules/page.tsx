import { requireWorkspace, canAdmin } from '@/lib/auth/guard';
import { getSettings } from '@/lib/settings';
import { Card } from '@/components/ui/kit';
import { ActionForm, Field, Input, Select, SubmitButton, Textarea } from '@/components/ui/forms';
import { SettingsHeader } from '@/components/settings/SettingsTabs';
import { AUTONOMY_AREAS, AUTONOMY_LEVELS } from '@/components/settings/areas';
import { saveAgentRules, saveBrand, saveMessagingRules } from '../actions';

export const metadata = { title: 'Rules · Settings' };
export const dynamic = 'force-dynamic';

const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00` }));

export default async function RulesPage() {
  const ctx = await requireWorkspace();
  const s = await getSettings(ctx.workspaceId);
  const admin = canAdmin(ctx.role);

  return (
    <div className="flex flex-col gap-6">
      <SettingsHeader active="rules" description={<>The guardrails every journey, campaign and agent move follows.{admin ? '' : ' Only admins can change them.'}</>} />

      <Card title="Messaging" description="Applies to marketing messages. Order updates and COD confirmations are not delayed.">
        <ActionForm action={saveMessagingRules} className="grid max-w-[720px] gap-4 sm:grid-cols-3">
          <Field label="Quiet hours start"><Select name="start" defaultValue={String(s.quietHours.start)} options={HOURS} disabled={!admin} /></Field>
          <Field label="Quiet hours end"><Select name="end" defaultValue={String(s.quietHours.end)} options={HOURS} disabled={!admin} /></Field>
          <Field label="Max messages per shopper" hint="In any 7 days. 0 means no cap."><Input name="frequencyCap" type="number" min={0} max={50} defaultValue={s.frequencyCap} disabled={!admin} /></Field>
          {admin && <div className="sm:col-span-3"><SubmitButton>Save messaging rules</SubmitButton></div>}
        </ActionForm>
      </Card>

      <Card title="Agent" description="How much the agent may do on its own in each area, and the limits it never crosses.">
        <ActionForm action={saveAgentRules} className="flex flex-col gap-5">
          <div className="overflow-hidden rounded-lg ring-1 ring-line">
            {AUTONOMY_AREAS.map((a) => {
              const cur = s.agent.autonomy?.[a.id] ?? 0;
              return (
                <fieldset key={a.id} className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 last:border-0">
                  <legend className="sr-only">{a.label}</legend>
                  <div className="min-w-[200px] flex-1">
                    <p className="text-[13.5px] font-medium">{a.label}</p>
                    <p className="text-[12px] text-ink-3">{a.hint}</p>
                  </div>
                  <div className="flex gap-1 rounded-lg bg-surface-2 p-1">
                    {AUTONOMY_LEVELS.map((label, lvl) => (
                      <label key={label} className="cursor-pointer">
                        <input type="radio" name={`autonomy.${a.id}`} value={lvl} defaultChecked={cur === lvl} disabled={!admin} className="peer sr-only" />
                        <span className="block rounded-md px-2.5 py-1 text-[12.5px] text-ink-3 transition-colors peer-checked:bg-surface peer-checked:font-medium peer-checked:text-ink peer-checked:shadow-sm peer-focus-visible:ring-2 peer-focus-visible:ring-brand">{label}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            })}
          </div>
          <div className="grid max-w-[480px] gap-4 sm:grid-cols-2">
            <Field label="Monthly discount budget (₹)" hint="Total discount value the agent may give away."><Input name="monthlyDiscountBudget" type="number" min={0} step={500} defaultValue={s.agent.monthlyDiscountBudget} disabled={!admin} /></Field>
            <Field label="Minimum margin (%)" hint="No offer may push an order below this."><Input name="minMarginPct" type="number" min={0} max={95} defaultValue={s.agent.minMarginPct} disabled={!admin} /></Field>
          </div>
          {admin && <div><SubmitButton>Save agent rules</SubmitButton></div>}
        </ActionForm>
      </Card>

      <Card title="Brand voice" description="Used when the agent and Studio write copy for you.">
        <ActionForm action={saveBrand} className="grid max-w-[720px] gap-4">
          <Field label="Voice" hint="e.g. Warm, playful, Hinglish is fine, never pushy."><Textarea name="voice" defaultValue={s.brand.voice} maxLength={600} disabled={!admin} /></Field>
          <Field label="Audience"><Textarea name="audience" rows={2} defaultValue={s.brand.audience} maxLength={600} disabled={!admin} /></Field>
          <Field label="What makes you different"><Textarea name="usp" rows={2} defaultValue={s.brand.usp} maxLength={600} disabled={!admin} /></Field>
          {admin && <div><SubmitButton>Save brand voice</SubmitButton></div>}
        </ActionForm>
      </Card>
    </div>
  );
}
