import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import * as G from '@/components/brand/glyphs';
import { canEdit, requireWorkspace } from '@/lib/auth/guard';
import { getSettings } from '@/lib/settings';
import { listSegments } from '@/lib/campaigns/audience';
import { utcToZonedInput } from '@/lib/campaigns/time';
import { loadTemplates } from '@/lib/automation/templates';
import Customer from '@/models/Customer';
import Store from '@/models/Store';
import Workspace from '@/models/Workspace';
import { Button, Card, EmptyState, Notice, PageHeader } from '@/components/ui/kit';
import { CampaignForm } from './CampaignForm';

export const metadata = { title: 'New campaign' };
export const dynamic = 'force-dynamic';

export default async function NewCampaignPage({ searchParams }: { searchParams: Promise<{ segment?: string }> }) {
  const ctx = await requireWorkspace();
  const sp = await searchParams;
  const [segments, tpl, settings, customer, store] = await Promise.all([
    listSegments(ctx.workspaceId),
    loadTemplates(ctx.workspaceId),
    getSettings(ctx.workspaceId),
    Customer.findOne({ workspaceId: ctx.ws, phone: { $nin: [null, ''] }, name: { $nin: [null, ''] } }).sort({ 'stats.lastOrderAt': -1 }).select('name').lean(),
    Store.findOne({ workspaceId: ctx.ws, uninstalledAt: { $exists: false } }).select('name').lean(),
  ]);
  const storeName = store?.name ?? (await Workspace.findById(ctx.ws).select('name').lean())?.name;
  const later = new Date(Math.ceil((Date.now() + 60 * 60_000) / (15 * 60_000)) * 15 * 60_000);

  const back = <Link href="/app/campaigns" className="inline-flex w-fit items-center gap-1.5 text-[12.5px] text-ink-3 hover:text-ink"><ArrowLeft className="size-3.5" />Campaigns</Link>;
  const header = <PageHeader icon={G.Campaign} title="New campaign" description="A one-off WhatsApp broadcast to a segment, sent through Zaptick." />;

  if (!tpl.connected) {
    return (
      <div className="flex flex-col gap-6">{back}{header}
        <Card><EmptyState icon={G.Integrations} title="Connect Zaptick to send campaigns" body="Campaigns go out as approved WhatsApp templates through your Zaptick account." action={<Button variant="primary" href="/app/integrations">Connect Zaptick</Button>} /></Card>
      </div>
    );
  }
  if (!tpl.templates) {
    return (
      <div className="flex flex-col gap-6">{back}{header}
        <Notice tone="danger" title="Couldn't load your templates from Zaptick">{tpl.error}. Check the API key in Integrations, then reload.</Notice>
      </div>
    );
  }
  if (!tpl.templates.length) {
    return (
      <div className="flex flex-col gap-6">{back}{header}
        <Card><EmptyState icon={G.Campaign} title="No approved templates yet" body="Create a Marketing template in Zaptick and wait for Meta to approve it (usually minutes). It will show up here." action={<Button href="https://zaptick.io" external>Open Zaptick</Button>} /></Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {back}
      {header}
      <CampaignForm
        segments={segments}
        preselect={sp.segment}
        templates={tpl.templates}
        sample={{ name: customer?.name, storeName }}
        sampleLabel={customer?.name ? 'customer' : undefined}
        timezone={settings.timezone}
        defaultLater={utcToZonedInput(later, settings.timezone)}
        canSend={canEdit(ctx.role)}
      />
    </div>
  );
}
