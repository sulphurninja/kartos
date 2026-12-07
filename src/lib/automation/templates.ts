import 'server-only';
import { listTemplates, zaptickKey, type ZaptickTemplate } from '@/lib/integrations/zaptick';
import { placeholderCount } from '@/lib/messaging/variables';
import type { TemplateInfo } from './logic';

/** What the builder and campaign form need to know about an approved template. Serialisable. */
export interface TemplateView extends TemplateInfo {
  id: string;
  category: string;
  content: string;
  buttons: Array<{ type: string; text: string; url?: string }>;
}

type Raw = Omit<ZaptickTemplate, 'variables'> & {
  buttons?: Array<Record<string, unknown>>;
  components?: Array<{ type?: string; text?: string; buttons?: Array<Record<string, unknown>> }>;
  variables?: unknown;
};

/** Zaptick returns its stored template rows; read the shapes we have seen tolerantly. */
export function toTemplateView(t: Raw): TemplateView {
  const bodyComponent = t.components?.find((c) => String(c.type).toUpperCase() === 'BODY');
  const content = String(t.content ?? bodyComponent?.text ?? '');
  const rawButtons = [
    ...(Array.isArray(t.buttons) ? t.buttons : []),
    ...((t.components ?? []).filter((c) => String(c.type).toUpperCase() === 'BUTTONS').flatMap((c) => c.buttons ?? [])),
  ];
  const buttons = rawButtons.map((b) => ({
    type: String(b.type ?? '').toUpperCase(),
    text: String(b.text ?? b.title ?? ''),
    url: typeof b.url === 'string' ? b.url : undefined,
  }));
  const declared = typeof t.variables === 'number' ? t.variables : Array.isArray(t.variables) ? t.variables.length : 0;
  return {
    id: String(t.id ?? t.name),
    name: t.name,
    language: t.language || undefined,
    category: String(t.category ?? '').toUpperCase(),
    content,
    variables: Math.max(placeholderCount(content), declared),
    buttons,
    hasUrlButton: buttons.some((b) => b.type === 'URL' && !!b.url && /\{\{\s*1\s*\}\}/.test(b.url)),
  };
}

export type TemplatesResult =
  | { connected: false; templates: null; error?: undefined }
  | { connected: true; templates: TemplateView[]; error?: undefined }
  | { connected: true; templates: null; error: string };

/** Approved templates for a workspace, or why they can't be shown. Never throws. */
export async function loadTemplates(workspaceId: string): Promise<TemplatesResult> {
  const key = await zaptickKey(workspaceId);
  if (!key) return { connected: false, templates: null };
  try {
    const list = await listTemplates(key);
    return { connected: true, templates: list.map((t) => toTemplateView(t as unknown as Raw)).sort((a, b) => a.name.localeCompare(b.name)) };
  } catch (err) {
    return { connected: true, templates: null, error: err instanceof Error ? err.message : 'Zaptick did not answer.' };
  }
}
