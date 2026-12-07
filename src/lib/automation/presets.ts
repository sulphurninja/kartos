import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import Automation from '@/models/Automation';
import { PRESETS, PRESET_BY_KEY, presetDefinition, type PresetKey } from './catalog';
import { activationErrors } from './logic';
import { loadTemplates } from './templates';

export { PRESETS, PRESET_BY_KEY, type PresetKey };

/**
 * Create (or return the existing) automation for a preset, as a draft.
 * With `template`, every message step uses it; with `activate`, the journey
 * goes live only if it passes the same checks as the Activate switch.
 */
export async function installPreset(
  workspaceId: string,
  key: PresetKey,
  opts?: { activate?: boolean; template?: string; userId?: string },
): Promise<{ id: string; created: boolean }> {
  if (!PRESET_BY_KEY[key]) throw new Error('Unknown journey template.');
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(workspaceId);
  const existing = await Automation.findOne({ workspaceId: ws, preset: key }).select('_id').lean();
  if (existing) return { id: String(existing._id), created: false };

  const settings = await getSettings(workspaceId);
  const def = presetDefinition(key, { firstNudgeMinutes: settings.recovery.firstNudgeMinutes });
  const steps = opts?.template ? def.steps.map((s) => (s.kind === 'message' ? { ...s, template: opts.template! } : s)) : def.steps;

  let doc;
  try {
    doc = await Automation.create({
      workspaceId: ws,
      name: def.name,
      description: def.description,
      preset: key,
      trigger: def.trigger,
      steps,
      status: 'draft',
      exitOnOrder: def.exitOnOrder,
      holdout: def.holdout,
      createdBy: opts?.userId ? new mongoose.Types.ObjectId(opts.userId) : undefined,
    });
  } catch (err) {
    // Two installs racing: the other one won.
    const again = await Automation.findOne({ workspaceId: ws, preset: key }).select('_id').lean();
    if (again) return { id: String(again._id), created: false };
    throw err;
  }

  if (opts?.activate) {
    const t = await loadTemplates(workspaceId);
    if (t.connected && t.templates && !activationErrors({ trigger: doc.trigger, steps: doc.steps }, t.templates).length) {
      await Automation.updateOne({ _id: doc._id }, { $set: { status: 'active', activatedAt: new Date() } });
    }
  }
  return { id: String(doc._id), created: true };
}
