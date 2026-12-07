import { NextRequest } from 'next/server';
import { requireWorkspace } from '@/lib/auth/guard';
import { getSettings } from '@/lib/settings';
import { dailySeries } from '@/lib/analytics/daily';
import { resolveRange } from '@/lib/analytics/range';
import { csvHeaders, toCsv } from '@/lib/analytics/csv';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/** Daily revenue and orders for the selected range, as CSV. */
export async function GET(req: NextRequest) {
  const ctx = await requireWorkspace();
  const sp = Object.fromEntries(req.nextUrl.searchParams);
  const tz = (await getSettings(ctx.workspaceId)).timezone || 'Asia/Kolkata';
  const r = resolveRange(sp, tz);
  const rows = await dailySeries(ctx.workspaceId, r.start, r.end, tz);
  const csv = toCsv(
    ['date', 'net_revenue', 'orders', 'aov', 'cod_orders', 'prepaid_orders', 'cod_revenue', 'prepaid_revenue'],
    rows.map((d) => [d.day, d.revenue.toFixed(2), d.orders, d.orders ? (d.revenue / d.orders).toFixed(2) : '0', d.codOrders, d.prepaidOrders, d.codRevenue.toFixed(2), d.prepaidRevenue.toFixed(2)]),
  );
  await audit(ctx.workspaceId, { kind: 'user', userId: ctx.userId, label: ctx.email }, 'analytics.exported', r.label);
  return new Response(csv, { headers: csvHeaders(`kartos-daily-${rows[0]?.day ?? 'empty'}-to-${rows.at(-1)?.day ?? 'empty'}.csv`) });
}
