import type { Tone } from '@/components/ui/kit';

export const MESSAGE_STATUS: Record<string, { label: string; tone: Tone }> = {
  queued: { label: 'Queued', tone: 'neutral' },
  sent: { label: 'Sent', tone: 'info' },
  delivered: { label: 'Delivered', tone: 'brand' },
  read: { label: 'Read', tone: 'success' },
  replied: { label: 'Replied', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
  skipped: { label: 'Skipped', tone: 'warning' },
};

export const SOURCE_LABEL: Record<string, string> = { automation: 'Journey', campaign: 'Campaign', manual: 'Manual', test: 'Test' };
