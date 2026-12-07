import 'server-only';
import { dbConnect } from '@/lib/db';
import Workspace, { DEFAULT_SETTINGS, type WorkspaceSettings } from '@/models/Workspace';

/** Deep-merge saved settings over defaults, so new settings never read as undefined. */
export function mergeSettings(saved?: Partial<WorkspaceSettings> | null): WorkspaceSettings {
  const s = (saved ?? {}) as Record<string, unknown>;
  const out = structuredClone(DEFAULT_SETTINGS) as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(s)) {
    const base = out[k];
    out[k] = base && typeof base === 'object' && !Array.isArray(base) && v && typeof v === 'object' && !Array.isArray(v)
      ? { ...(base as object), ...(v as object) }
      : v;
  }
  return out as unknown as WorkspaceSettings;
}

export async function getSettings(workspaceId: string): Promise<WorkspaceSettings> {
  await dbConnect();
  const ws = await Workspace.findById(workspaceId).select('settings').lean();
  return mergeSettings(ws?.settings);
}

/** Patch one settings group, e.g. updateSettings(id, 'cod', { confirm: false }). */
export async function updateSettings<K extends keyof WorkspaceSettings>(workspaceId: string, key: K, patch: Partial<WorkspaceSettings[K]>) {
  await dbConnect();
  const current = await getSettings(workspaceId);
  const next = typeof current[key] === 'object' && !Array.isArray(current[key]) ? { ...(current[key] as object), ...patch } : patch;
  await Workspace.updateOne({ _id: workspaceId }, { $set: { [`settings.${String(key)}`]: next } });
}
