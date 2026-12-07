import { NextResponse, type NextRequest } from 'next/server';
import { requireWorkspace } from '@/lib/auth/guard';
import { getSettings } from '@/lib/settings';
import { DEFAULT_EXPORT_RATE, MIN_SHIPPED, csvCell, pincodeTable } from '@/lib/cod/pincodes';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * Pincode blocklist as CSV, for GoKwik's COD pincode blocklist upload.
 * Blocked pincodes plus every pincode at or above `minRate` RTO (default
 * 25%) with at least 5 shipped orders. GoKwik's checkout enforces it.
 *   ?format=gokwik (default): one "pincode" column
 *   ?format=full: with orders, RTO and reason, for review
 */
export async function GET(req: NextRequest) {
  const ctx = await requireWorkspace();
  const format = req.nextUrl.searchParams.get('format') === 'full' ? 'full' : 'gokwik';
  const minRateRaw = Number(req.nextUrl.searchParams.get('minRate'));
  const minRate = Number.isFinite(minRateRaw) && minRateRaw > 0 && minRateRaw <= 1 ? minRateRaw : DEFAULT_EXPORT_RATE;

  const [{ cod }, rows] = await Promise.all([getSettings(ctx.workspaceId), pincodeTable(ctx.workspaceId, { days: 180, minShipped: MIN_SHIPPED, limit: 5000 })]);
  const blocked = new Set(cod.blockedPincodes ?? []);
  const byPin = new Map(rows.map((r) => [r.pincode, r]));
  const pins = new Set<string>([...blocked, ...rows.filter((r) => r.rate >= minRate).map((r) => r.pincode)]);
  const list = [...pins].sort();

  const lines = format === 'gokwik'
    ? ['pincode', ...list]
    : [
        ['pincode', 'city', 'state', 'orders', 'shipped', 'rto', 'rto_rate_pct', 'reason'].join(','),
        ...list.map((p) => {
          const r = byPin.get(p);
          const reason = blocked.has(p) ? (r && r.rate >= minRate ? 'blocked + high RTO' : 'blocked') : 'high RTO';
          return [p, r?.city, r?.state, r?.orders ?? '', r?.shipped ?? '', r?.rto ?? '', r ? Math.round(r.rate * 1000) / 10 : '', reason].map(csvCell).join(',');
        }),
      ];

  await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'cod.pincodes_exported', `${list.length} pincodes`, format);
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(lines.join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="cod-blocklist-${format}-${date}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
