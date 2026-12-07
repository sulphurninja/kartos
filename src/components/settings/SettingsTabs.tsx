import * as G from '@/components/brand/glyphs';
import { LinkTabs, PageHeader } from '@/components/ui/kit';

const TABS = [
  { id: 'store', label: 'Store', href: '/app/settings' },
  { id: 'team', label: 'Team', href: '/app/settings/team' },
  { id: 'rules', label: 'Rules', href: '/app/settings/rules' },
  { id: 'appearance', label: 'Appearance', href: '/app/settings/appearance' },
  { id: 'activity', label: 'Activity', href: '/app/settings/activity' },
] as const;

export type SettingsTab = (typeof TABS)[number]['id'];

/** Shared header for every Settings tab. Each tab is its own URL. */
export function SettingsHeader({ active, description, actions }: { active: SettingsTab; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <PageHeader icon={G.Settings} title="Settings" description={description} actions={actions}>
      <LinkTabs active={active} items={TABS.map((t) => ({ ...t }))} />
    </PageHeader>
  );
}
