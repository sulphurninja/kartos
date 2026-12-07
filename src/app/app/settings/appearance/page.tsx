import { BRAND } from '@/lib/brand';
import { cookies } from 'next/headers';
import { requireWorkspace } from '@/lib/auth/guard';
import { DEFAULT_THEME, THEME_COOKIE, THEMES, type ThemeId } from '@/lib/brand';
import { Card } from '@/components/ui/kit';
import { SchemeToggle, ThemePicker } from '@/components/ThemeControls';
import { SettingsHeader } from '@/components/settings/SettingsTabs';

export const metadata = { title: 'Appearance · Settings' };
export const dynamic = 'force-dynamic';

export default async function AppearancePage() {
  await requireWorkspace();
  const themeCookie = (await cookies()).get(THEME_COOKIE)?.value as ThemeId | undefined;
  const theme: ThemeId = themeCookie && themeCookie in THEMES ? themeCookie : DEFAULT_THEME;
  return (
    <div className="flex flex-col gap-6">
      <SettingsHeader active="appearance" description={`How ${BRAND.name} looks for you, on this device. Nobody else is affected.`} />
      <Card title="Theme">
        <ThemePicker initial={theme} />
      </Card>
      <Card title="Light or dark" action={<SchemeToggle />}>
        <p className="text-[13px] text-ink-2">Switch with the half-filled circle, here or in the top bar.</p>
      </Card>
    </div>
  );
}
