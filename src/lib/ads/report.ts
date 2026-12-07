import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import { getIntegration } from '@/lib/integrations/store';
import AdInsight from '@/models/AdInsight';
import AdCreative from '@/models/AdCreative';
import Order from '@/models/Order';
import { blended, detectFatigue, istDayStart, lastDays, ratios, sumRows, type Blended, type DailyAdRow, type FatigueResult, type Totals } from './metrics';

/**
 * Everything the Ads page reads, from Mongo only (the sync job does the
 * fetching). Plain serialisable output.
 */
export interface MetaState {
  connected: boolean;
  status: 'not_connected' | 'connected' | 'error' | 'disconnected';
  account?: string;
  lastSyncAt?: string;
  syncError?: string;
  lastError?: string;
}

export async function getMetaState(workspaceId: string): Promise<MetaState> {
  const row = await getIntegration(workspaceId, 'meta');
  if (!row || row.status === 'disconnected') return { connected: false, status: 'not_connected' };
  const c = row.config ?? {};
  return {
    connected: row.status === 'connected',
    status: row.status,
    account: typeof c.summary === 'string' ? c.summary : typeof c.adAccountId === 'string' ? c.adAccountId : undefined,
    lastSyncAt: typeof c.lastSyncAt === 'string' ? c.lastSyncAt : undefined,
    syncError: typeof c.syncError === 'string' ? c.syncError : undefined,
    lastError: row.lastError,
  };
}

export interface Row extends Totals {
  id: string;
  name: string;
  roas: number | null; cpa: number | null; ctr: number | null; cpm: number | null;
}
export interface AdRow extends Row {
  campaignName?: string;
  campaignId: string;
  thumbnailUrl?: string;
  title?: string;
  body?: string;
  frequency: number | null;
  fatigue: FatigueResult;
  spark: number[];
}
export interface UtmRow { source: string; campaign: string; orders: number; revenue: number }
export interface CampaignRow extends Row { ads: number; utmRevenue: number | null; utmOrders: number | null }

export interface AdsReport {
  days: number;
  from: string;
  to: string;
  totals: Totals & ReturnType<typeof ratios>;
  blended: Blended;
  shopifyOrders: number;
  series: { dates: string[]; spend: number[]; metaRevenue: number[]; shopifyRevenue: number[] };
  campaigns: CampaignRow[];
  ads: AdRow[];
  fatigued: AdRow[];
  utm: { rows: UtmRow[]; bySource: Array<{ source: string; orders: number; revenue: number }>; untagged: { orders: number; revenue: number } };
  hasRows: boolean;
}

const withRatios = <T extends Totals>(t: T) => ({ ...t, ...ratios(t) });
const key = (s?: string) => (s ?? '').trim().toLowerCase();

export async function loadAdsReport(workspaceId: string, days: number): Promise<AdsReport> {
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(workspaceId);
  const dates = lastDays(days);
  const from = dates[0]!;
  const to = dates.at(-1)!;
  const since30 = lastDays(30)[0]!;
  // Only the currently connected ad account, if the merchant switched accounts.
  const integ = await getIntegration(workspaceId, 'meta');
  const rawAct = String(integ?.config?.adAccountId ?? '').trim();
  const act = rawAct ? (rawAct.startsWith('act_') ? rawAct : `act_${rawAct}`) : undefined;

  const [insights, orderDays, utmAgg] = await Promise.all([
    AdInsight.find({ workspaceId: ws, date: { $gte: since30 }, ...(act ? { adAccountId: act } : {}) }).select('-_id -workspaceId -syncedAt -adAccountId').lean(),
    Order.aggregate<{ _id: string; revenue: number; orders: number }>([
      { $match: { workspaceId: ws, placedAt: { $gte: istDayStart(from) }, cancelledAt: null } },
      { $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$placedAt', timezone: 'Asia/Kolkata' } },
        revenue: { $sum: { $subtract: [{ $ifNull: ['$total', 0] }, { $ifNull: ['$refundedTotal', 0] }] } },
        orders: { $sum: 1 },
      } },
    ]),
    Order.aggregate<{ _id: { source?: string; campaign?: string }; revenue: number; orders: number }>([
      { $match: { workspaceId: ws, placedAt: { $gte: istDayStart(from) }, cancelledAt: null } },
      { $group: {
        _id: { source: { $toLower: { $ifNull: ['$utm.source', ''] } }, campaign: { $ifNull: ['$utm.campaign', ''] } },
        revenue: { $sum: { $subtract: [{ $ifNull: ['$total', 0] }, { $ifNull: ['$refundedTotal', 0] }] } },
        orders: { $sum: 1 },
      } },
      { $sort: { revenue: -1 } },
      { $limit: 200 },
    ]),
  ]);

  const inRange = insights.filter((r) => r.date >= from);
  const totals = sumRows(inRange);
  const shopifyByDay = new Map(orderDays.map((d) => [d._id, d]));
  const shopifyRevenue = orderDays.reduce((s, d) => s + d.revenue, 0);
  const shopifyOrders = orderDays.reduce((s, d) => s + d.orders, 0);

  const spendByDay = new Map<string, { spend: number; rev: number }>();
  for (const r of inRange) {
    const d = spendByDay.get(r.date) ?? { spend: 0, rev: 0 };
    d.spend += r.spend; d.rev += r.purchaseValue;
    spendByDay.set(r.date, d);
  }

  // UTM breakdown.
  const utmRows: UtmRow[] = utmAgg.map((u) => ({ source: u._id.source || '', campaign: u._id.campaign || '', orders: u.orders, revenue: u.revenue }));
  const untagged = utmRows.filter((u) => !u.source && !u.campaign).reduce((s, u) => ({ orders: s.orders + u.orders, revenue: s.revenue + u.revenue }), { orders: 0, revenue: 0 });
  const sourceMap = new Map<string, { orders: number; revenue: number }>();
  for (const u of utmRows) {
    if (!u.source && !u.campaign) continue;
    const s = sourceMap.get(u.source || '(no source)') ?? { orders: 0, revenue: 0 };
    s.orders += u.orders; s.revenue += u.revenue;
    sourceMap.set(u.source || '(no source)', s);
  }
  const utmByCampaign = new Map<string, { orders: number; revenue: number }>();
  for (const u of utmRows) {
    if (!u.campaign) continue;
    const k = key(u.campaign);
    const s = utmByCampaign.get(k) ?? { orders: 0, revenue: 0 };
    s.orders += u.orders; s.revenue += u.revenue;
    utmByCampaign.set(k, s);
  }

  // Campaigns.
  const campMap = new Map<string, { name: string; rows: typeof inRange; ads: Set<string> }>();
  for (const r of inRange) {
    const c = campMap.get(r.campaignId) ?? { name: r.campaignName ?? r.campaignId, rows: [], ads: new Set<string>() };
    c.rows.push(r); c.ads.add(r.adId);
    if (r.campaignName) c.name = r.campaignName;
    campMap.set(r.campaignId, c);
  }
  const campaigns: CampaignRow[] = [...campMap.entries()].map(([id, c]) => {
    const utm = utmByCampaign.get(key(c.name)) ?? utmByCampaign.get(key(id));
    return { id, name: c.name, ads: c.ads.size, ...withRatios(sumRows(c.rows)), utmRevenue: utm?.revenue ?? null, utmOrders: utm?.orders ?? null };
  }).sort((a, b) => b.spend - a.spend);

  // Ads (+ fatigue over the full stored 30 days).
  const byAd = new Map<string, typeof insights>();
  for (const r of insights) { const l = byAd.get(r.adId) ?? []; l.push(r); byAd.set(r.adId, l); }
  const activeAdIds = [...new Set(inRange.map((r) => r.adId))];
  const creatives = await AdCreative.find({ workspaceId: ws, adId: { $in: activeAdIds } }).select('adId thumbnailUrl title body periodFrequency').lean();
  const cMap = new Map(creatives.map((c) => [c.adId, c]));

  const ads: AdRow[] = activeAdIds.map((adId) => {
    const all = (byAd.get(adId) ?? []).sort((a, b) => a.date.localeCompare(b.date));
    const range = all.filter((r) => r.date >= from);
    const last = all.at(-1)!;
    const cr = cMap.get(adId);
    const daily: DailyAdRow[] = all.map((r) => ({ date: r.date, adId, spend: r.spend, impressions: r.impressions, reach: r.reach, clicks: r.clicks, linkClicks: r.linkClicks, purchases: r.purchases, purchaseValue: r.purchaseValue }));
    const fatigue = detectFatigue(daily, cr?.periodFrequency ?? null);
    return {
      id: adId, name: last.adName ?? adId, campaignId: last.campaignId, campaignName: last.campaignName,
      thumbnailUrl: cr?.thumbnailUrl, title: cr?.title, body: cr?.body,
      frequency: cr?.periodFrequency ?? fatigue.frequency,
      fatigue,
      spark: dates.map((d) => { const r = range.find((x) => x.date === d); return r && r.impressions ? (r.linkClicks || r.clicks) / r.impressions * 100 : 0; }),
      ...withRatios(sumRows(range)),
    };
  }).sort((a, b) => b.spend - a.spend);

  return {
    days, from, to,
    totals: withRatios(totals),
    blended: blended({ spend: totals.spend, metaRevenue: totals.purchaseValue, shopifyRevenue, shopifyOrders }),
    shopifyOrders,
    series: {
      dates,
      spend: dates.map((d) => spendByDay.get(d)?.spend ?? 0),
      metaRevenue: dates.map((d) => spendByDay.get(d)?.rev ?? 0),
      shopifyRevenue: dates.map((d) => shopifyByDay.get(d)?.revenue ?? 0),
    },
    campaigns,
    ads,
    fatigued: ads.filter((a) => a.fatigue.fatigued),
    utm: {
      rows: utmRows.filter((u) => u.source || u.campaign).slice(0, 30),
      bySource: [...sourceMap.entries()].map(([source, v]) => ({ source, ...v })).sort((a, b) => b.revenue - a.revenue),
      untagged,
    },
    hasRows: insights.length > 0,
  };
}
