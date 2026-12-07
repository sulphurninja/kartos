import 'server-only';
import { dbConnect } from '@/lib/db';
import { getCredentials } from '@/lib/integrations/store';
import Creative from '@/models/Creative';
import { authHeader, getStatus, HiggsfieldError } from './higgsfield';

/**
 * Every minute: poll pending Higgsfield generations and store result URLs.
 * Bounded per tick; jobs older than 3 hours are failed as timed out.
 */
const MAX_PER_TICK = 100;
const TIMEOUT_MS = 3 * 3_600_000;

export async function pollCreativeJobs(): Promise<string | void> {
  await dbConnect();
  // OpenAI images run in-process; one still "generating" after 15 minutes died with its server.
  await Creative.updateMany(
    { provider: 'openai', status: 'generating', updatedAt: { $lt: new Date(Date.now() - 15 * 60_000) } },
    { $set: { status: 'failed', error: 'Generation was interrupted. Please try again.' }, $unset: { progress: 1 } },
  );
  const pending = await Creative.find({ provider: 'higgsfield', status: { $in: ['queued', 'generating'] }, providerJobId: { $exists: true } })
    .sort({ lastPolledAt: 1 }).limit(MAX_PER_TICK).select('workspaceId providerJobId statusUrl createdAt polls').lean();
  if (!pending.length) return;

  const authCache = new Map<string, string | Error>();
  const authFor = async (ws: string) => {
    if (!authCache.has(ws)) {
      const creds = await getCredentials(ws, 'higgsfield');
      try { authCache.set(ws, creds ? authHeader(creds.secrets) : new Error('Higgsfield was disconnected before this finished.')); } catch (err) { authCache.set(ws, err as Error); }
    }
    return authCache.get(ws)!;
  };

  let done = 0; let failed = 0;
  for (const c of pending) {
    const ws = String(c.workspaceId);
    const now = new Date();
    const auth = await authFor(ws);
    if (auth instanceof Error) {
      await Creative.updateOne({ _id: c._id }, { $set: { status: 'failed', error: auth.message, lastPolledAt: now } });
      failed++; continue;
    }
    try {
      const s = await getStatus(auth, c.providerJobId!, c.statusUrl);
      if (s.state === 'done') {
        await Creative.updateOne({ _id: c._id }, { $set: { status: 'ready', output: { urls: s.urls, thumbnailUrl: s.urls[0] }, expiresAt: s.expiresAt ?? new Date(now.getTime() + 7 * 86_400_000), lastPolledAt: now }, $inc: { polls: 1 }, $unset: { error: 1 } });
        done++;
      } else if (s.state === 'failed') {
        await Creative.updateOne({ _id: c._id }, { $set: { status: 'failed', error: s.error, lastPolledAt: now }, $inc: { polls: 1 } });
        failed++;
      } else if (now.getTime() - new Date(c.createdAt).getTime() > TIMEOUT_MS) {
        await Creative.updateOne({ _id: c._id }, { $set: { status: 'failed', error: 'Higgsfield did not finish within 3 hours.', lastPolledAt: now }, $inc: { polls: 1 } });
        failed++;
      } else {
        await Creative.updateOne({ _id: c._id }, { $set: { status: 'generating', lastPolledAt: now }, $inc: { polls: 1 } });
      }
    } catch (err) {
      // Auth failures are final; network blips are retried next tick.
      const final = err instanceof HiggsfieldError && (err.status === 401 || err.status === 403 || err.status === 404);
      await Creative.updateOne({ _id: c._id }, {
        $set: { lastPolledAt: now, ...(final ? { status: 'failed', error: err.message } : {}) },
        $inc: { polls: 1 },
      });
      if (final) failed++;
    }
  }
  return `${pending.length} polled, ${done} ready, ${failed} failed`;
}
