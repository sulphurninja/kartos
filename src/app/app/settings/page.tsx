import { BRAND } from '@/lib/brand';
import { requireWorkspace, canAdmin } from '@/lib/auth/guard';
import { getSettings } from '@/lib/settings';
import { isShopifyConfigured } from '@/lib/shopify/config';
import Workspace from '@/models/Workspace';
import { Card, Notice } from '@/components/ui/kit';
import { ActionForm, Field, Input, Select, SubmitButton } from '@/components/ui/forms';
import { SettingsHeader } from '@/components/settings/SettingsTabs';
import { StoresPanel } from '@/components/settings/StoresPanel';
import { saveWorkspace } from './actions';

export const metadata = { title: 'Settings' };
export const dynamic = 'force-dynamic';

const SHOPIFY_RESULT: Record<string, { tone: 'success' | 'danger'; text: string }> = {
  connected: { tone: 'success', text: 'Store connected. Your order history is importing now.' },
  invalid_shop: { tone: 'danger', text: "That doesn't look like a Shopify store. Use the name before .myshopify.com." },
  invalid_signature: { tone: 'danger', text: "We couldn't verify that response from Shopify. Please try again." },
  expired: { tone: 'danger', text: 'That connection attempt expired. Please try again.' },
  linked_elsewhere: { tone: 'danger', text: `This store is already connected to another ${BRAND.name} workspace.` },
  not_configured: { tone: 'danger', text: 'Shopify is not configured on this server yet.' },
  failed: { tone: 'danger', text: 'Connecting the store failed. Please try again.' },
};

const COMMON_TZ = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'UTC'];

export default async function SettingsStorePage({ searchParams }: { searchParams: Promise<{ shopify?: string; tab?: string }> }) {
  const ctx = await requireWorkspace();
  const { shopify } = await searchParams;
  const [workspace, settings] = await Promise.all([Workspace.findById(ctx.ws).select('name').lean(), getSettings(ctx.workspaceId)]);
  const result = shopify ? SHOPIFY_RESULT[shopify] : undefined;
  const admin = canAdmin(ctx.role);
  const zones = [...new Set([settings.timezone, ...COMMON_TZ, ...Intl.supportedValuesOf('timeZone')])];

  return (
    <div className="flex flex-col gap-6">
      <SettingsHeader active="store" description={<>Your store connection and how <b>{workspace?.name ?? 'this workspace'}</b> counts days and money.</>} />
      {result && <Notice tone={result.tone}>{result.text}</Notice>}

      <Card title="Shopify stores" description={`${BRAND.name} reads orders, customers and checkouts. It never changes your store without asking.`}>
        <StoresPanel configured={isShopifyConfigured()} canManage={admin} />
      </Card>

      <Card title="Workspace" description={admin ? 'Timezone decides where “today” starts on every report.' : 'Only admins can change these.'}>
        <ActionForm action={saveWorkspace} className="grid max-w-[720px] gap-4 sm:grid-cols-3">
          <Field label="Workspace name" className="sm:col-span-3"><Input name="name" defaultValue={workspace?.name} required maxLength={80} disabled={!admin} /></Field>
          <Field label="Timezone" className="sm:col-span-2"><Select name="timezone" defaultValue={settings.timezone} disabled={!admin} options={zones} /></Field>
          <Field label="Currency" hint="Reports show ₹ today."><Input name="currency" defaultValue={settings.currency} maxLength={3} disabled={!admin} /></Field>
          {admin && <div className="sm:col-span-3"><SubmitButton>Save</SubmitButton></div>}
        </ActionForm>
      </Card>
    </div>
  );
}
