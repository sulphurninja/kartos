import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import { getCredentials } from '@/lib/integrations/store';
import Integration from '@/models/Integration';
import AdInsight from '@/models/AdInsight';
import AdCreative from '@/models/AdCreative';
import { addToCartsFrom, istDate, purchasesFrom, type MetaAction } from './metrics';

/**
 * Meta Marketing API sync. Hourly job + "Sync now" button. Pulls ad-level
 * daily insights into AdInsight (30 days on the first sync, the last 3 days
 * after, since Meta restates recent days), the 30-day de-duplicated
 * frequency per ad, and creative thumbnails (cached, refreshed every 3 days
 * because Meta's CDN links expire).
 */
const GRAPH = 'https://graph.facebook.com/v21.0';
const FIELDS = [
  'date_start', 'campaign_id', 'campaign_name', 'adset_id', 'adset_name', 'ad_id', 'ad_name',
  'spend', 'impressions', 'reach', 'frequency', 'clicks', 'inline_link_clicks', 'ctr', 'cpm', 'actions', 'action_values',
].join(',');
const MAX_PAGES = 60;
const CREATIVE_TTL_MS = 3 * 86_400_000;

export class MetaApiError extends Error {
  constructor(message: string, public code?: number, public subcode?: number, public status?: number) { super(message); }
  /** 190 = token invalid/expired; 102 = session expired. The merchant must reconnect. */
  get tokenExpired() { return this.code === 190 || this.code === 102; }
}

type GraphError = { error?: { message?: string; code?: number; error_subcode?: number } };

async function graphGet<T>(url: string, attempt = 0): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(30_000) });
  } catch (err) {
    if (attempt < 2) { await new Promise((r) => setTimeout(r, 1500 * (attempt + 1))); return graphGet(url, attempt + 1); }
    throw new MetaApiError(`Could not reach Meta: ${err instanceof Error ? err.message : String(err)}`);
  }
  const body = (await res.json().catch(() => ({}))) as T & GraphError;
  if (!res.ok || body.error) {
    const e = body.error ?? {};
    // Transient: 5xx, or Meta's "please retry" codes (1, 2).
    if ((res.status >= 500 || e.code === 1 || e.code === 2) && attempt < 2) {
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      return graphGet(url, attempt + 1);
    }
    throw new MetaApiError(e.message ?? `Meta returned ${res.status}`, e.code, e.error_subcode, res.status);
  }
  return body;
}

interface InsightRow {
  date_start: string; campaign_id: string; campaign_name?: string; adset_id?: string; adset_name?: string; ad_id: string; ad_name?: string;
  spend?: string; impressions?: string; reach?: string; frequency?: string; clicks?: string; inline_link_clicks?: string; ctr?: string; cpm?: string;
  actions?: MetaAction[]; action_values?: MetaAction[];
}
type Paged<T> = { data: T[]; paging?: { next?: string } };

async function allPages<T>(firstUrl: string): Promise<T[]> {
  const out: T[] = [];
  let url: string | undefined = firstUrl;
  for (let i = 0; url && i < MAX_PAGES; i++) {
    const page: Paged<T> = await graphGet<Paged<T>>(url);
    out.push(...(page.data ?? []));
    url = page.paging?.next;
  }
  return out;
}

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const normaliseAct = (id: string) => (id.trim().startsWith('act_') ? id.trim() : `act_${id.trim()}`);

export interface SyncResult { rows: number; ads: number; from: string; to: string }

/** Sync one workspace's ad account. Records status on the Integration either way. */
export async function syncAdAccount(workspaceId: string): Promise<SyncResult> {
  await dbConnect();
  const creds = await getCredentials(workspaceId, 'meta');
  const token = creds?.secrets.accessToken;
  const rawAct = String(creds?.config.adAccountId ?? '');
  if (!creds || !token || !rawAct) throw new Error('Connect Meta Ads in Integrations first.');
  const act = normaliseAct(rawAct);
  const ws = new mongoose.Types.ObjectId(workspaceId);
  const filter = { workspaceId: ws, provider: 'meta' as const };

  // Full 30 days on the first sync or when the ad account changed; otherwise
  // the last 3 days, widened to cover any gap since the last good sync.
  const lastSync = typeof creds.config.lastSyncAt === 'string' ? Date.parse(creds.config.lastSyncAt) : NaN;
  const firstSync = !Number.isFinite(lastSync) || creds.config.lastSyncAccount !== act;
  const now = new Date();
  const to = istDate(now);
  const backDays = firstSync ? 29 : Math.min(29, Math.max(2, Math.ceil((now.getTime() - lastSync) / 86_400_000) + 2));
  const from = istDate(new Date(now.getTime() - backDays * 86_400_000));
  const from30 = istDate(new Date(now.getTime() - 29 * 86_400_000));

  try {
    const auth = `access_token=${encodeURIComponent(token)}`;
    const range = (since: string) => encodeURIComponent(JSON.stringify({ since, until: to }));

    // 1. Daily ad-level insights.
    const rows = await allPages<InsightRow>(
      `${GRAPH}/${act}/insights?level=ad&time_increment=1&time_range=${range(from)}&fields=${FIELDS}&limit=500&${auth}`,
    );
    if (rows.length) {
      const syncedAt = new Date();
      await AdInsight.bulkWrite(rows.map((r) => ({
        updateOne: {
          filter: { workspaceId: ws, adId: r.ad_id, date: r.date_start },
          update: {
            $set: {
              adAccountId: act, campaignId: r.campaign_id, campaignName: r.campaign_name, adsetId: r.adset_id, adsetName: r.adset_name, adName: r.ad_name,
              spend: n(r.spend), impressions: n(r.impressions), reach: n(r.reach), frequency: n(r.frequency),
              clicks: n(r.clicks), linkClicks: n(r.inline_link_clicks), ctr: n(r.ctr), cpm: n(r.cpm),
              purchases: purchasesFrom(r.actions), purchaseValue: purchasesFrom(r.action_values), addToCarts: addToCartsFrom(r.actions),
              syncedAt,
            },
          },
          upsert: true,
        },
      })), { ordered: false });
    }

    // 2. De-duplicated 30-day frequency per ad (for fatigue).
    const period = await allPages<{ ad_id: string; ad_name?: string; campaign_id?: string; reach?: string; frequency?: string }>(
      `${GRAPH}/${act}/insights?level=ad&time_range=${range(from30)}&fields=ad_id,ad_name,campaign_id,reach,frequency&limit=500&${auth}`,
    );
    if (period.length) {
      await AdCreative.bulkWrite(period.map((p) => ({
        updateOne: {
          filter: { workspaceId: ws, adId: p.ad_id },
          update: { $set: { adName: p.ad_name, campaignId: p.campaign_id, periodFrequency: n(p.frequency), periodReach: n(p.reach), periodFrom: from30, periodTo: to } },
          upsert: true,
        },
      })), { ordered: false });
    }

    // 3. Creative thumbnails, for ads we have not fetched recently.
    const adIds = [...new Set([...rows.map((r) => r.ad_id), ...period.map((p) => p.ad_id)])];
    await refreshCreatives(ws, adIds, token);

    await Integration.updateOne(filter, {
      $set: { 'config.lastSyncAt': new Date().toISOString(), 'config.lastSyncAccount': act, 'config.lastSyncRows': rows.length, 'config.syncError': null, status: 'connected', lastCheckedAt: new Date() },
      $unset: { lastError: 1 },
    });
    return { rows: rows.length, ads: adIds.length, from, to };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const expired = err instanceof MetaApiError && err.tokenExpired;
    await Integration.updateOne(filter, {
      $set: {
        'config.syncError': message,
        'config.lastSyncAttemptAt': new Date().toISOString(),
        lastCheckedAt: new Date(),
        ...(expired ? { status: 'error', lastError: `Meta token expired or was revoked. Reconnect Meta Ads. (${message})` } : {}),
      },
    });
    throw err;
  }
}

async function refreshCreatives(ws: mongoose.Types.ObjectId, adIds: string[], token: string) {
  if (!adIds.length) return;
  const fresh = await AdCreative.find({ workspaceId: ws, adId: { $in: adIds }, creativeFetchedAt: { $gt: new Date(Date.now() - CREATIVE_TTL_MS) } }).select('adId').lean();
  const have = new Set(fresh.map((f) => f.adId));
  const todo = adIds.filter((id) => !have.has(id)).slice(0, 500);
  for (let i = 0; i < todo.length; i += 50) {
    const chunk = todo.slice(i, i + 50);
    try {
      const res = await graphGet<Record<string, { id: string; creative?: { thumbnail_url?: string; title?: string; body?: string } }>>(
        `${GRAPH}/?ids=${chunk.join(',')}&fields=creative{thumbnail_url,title,body}&access_token=${encodeURIComponent(token)}`,
      );
      await AdCreative.bulkWrite(chunk.map((id) => {
        const c = res[id]?.creative;
        return {
          updateOne: {
            filter: { workspaceId: ws, adId: id },
            update: { $set: { thumbnailUrl: c?.thumbnail_url, title: c?.title, body: c?.body, creativeFetchedAt: new Date() }, $unset: { creativeError: 1 } },
            upsert: true,
          },
        };
      }), { ordered: false });
    } catch (err) {
      if (err instanceof MetaApiError && err.tokenExpired) throw err;
      // A deleted ad in the batch fails the whole call; note it and move on.
      await AdCreative.updateMany({ workspaceId: ws, adId: { $in: chunk } }, { $set: { creativeError: err instanceof Error ? err.message : String(err), creativeFetchedAt: new Date() } });
    }
  }
}

/** Hourly job: every workspace with a connected Meta ad account. */
export async function syncAllAdAccounts(): Promise<string | void> {
  await dbConnect();
  const rows = await Integration.find({ provider: 'meta', status: 'connected' }).select('workspaceId').limit(200).lean();
  if (!rows.length) return 'no connected ad accounts';
  let ok = 0;
  let failed = 0;
  for (const r of rows) {
    try { await syncAdAccount(String(r.workspaceId)); ok++; } catch (err) {
      failed++;
      console.error('[ads.sync]', String(r.workspaceId), err instanceof Error ? err.message : err);
    }
  }
  return `${ok} synced, ${failed} failed`;
}
