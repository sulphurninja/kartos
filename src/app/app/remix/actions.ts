'use server';

import mongoose from 'mongoose';
import { action, requireWorkspace, type ActionResult } from '@/lib/auth/guard';
import Creative from '@/models/Creative';

export interface RemixStatus {
  status: 'generating' | 'ready' | 'failed';
  stage?: 'reading' | 'writing' | 'painting' | 'finishing';
  preview?: string;
  url?: string;
  headline?: string;
  primaryText?: string;
  cta?: string;
  error?: string;
}

/** Polled by the Remix Lab every couple of seconds while a remix renders. */
export async function remixStatus(id: string): Promise<ActionResult<RemixStatus>> {
  return action(async () => {
    const ctx = await requireWorkspace();
    if (!mongoose.isValidObjectId(id)) return { ok: false, error: 'Not found' };
    const c = await Creative.findOne({ _id: id, workspaceId: ctx.ws }).select('status progress output error').lean();
    if (!c) return { ok: false, error: 'This remix was deleted.' };
    const v = c.output?.variants?.[0];
    return {
      ok: true,
      data: {
        status: c.status === 'failed' ? 'failed' : c.status === 'generating' || c.status === 'queued' ? 'generating' : 'ready',
        stage: c.progress?.stage,
        preview: c.progress?.preview,
        url: c.output?.urls?.[0],
        headline: v?.headline,
        primaryText: v?.primaryText,
        cta: v?.cta,
        error: c.error,
      },
    };
  });
}
