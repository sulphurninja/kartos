import 'server-only';
import { dbConnect } from '@/lib/db';
import { maskPhone } from '@/lib/format';
import { TIERS, type Tier } from '@/lib/rfm/tiers';
import Customer from '@/models/Customer';
import { csvCell, csvHeaders } from './csv';

export const EXPORT_LIMIT = 100_000;

const HEADER = ['name', 'phone', 'email', 'tier', 'orders', 'total_spent', 'aov', 'first_order', 'last_order', 'cod_orders', 'rto_orders', 'refunded_orders', 'discounted_orders', 'shop'];

/**
 * Stream customers matching `filter` as CSV, straight from a cursor so a big
 * export never sits in memory. Contact details are masked unless the caller
 * may export them (member and above).
 */
export async function customersCsvResponse(filter: Record<string, unknown>, sort: Record<string, 1 | -1>, opts: { includeContact: boolean; filename: string }): Promise<Response> {
  await dbConnect();
  const cursor = Customer.find(filter)
    .sort(sort)
    .limit(EXPORT_LIMIT)
    .select('name phone email rfm.tier stats shop')
    .lean()
    .cursor({ batchSize: 500 });
  const enc = new TextEncoder();
  const line = (cells: unknown[]) => enc.encode(cells.map(csvCell).join(',') + '\r\n');
  const date = (d?: Date) => (d ? new Date(d).toISOString().slice(0, 10) : '');

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(line(HEADER));
      try {
        for await (const c of cursor) {
          const s = c.stats ?? ({} as NonNullable<typeof c.stats>);
          controller.enqueue(line([
            c.name ?? '',
            opts.includeContact ? c.phone ?? '' : maskPhone(c.phone),
            opts.includeContact ? c.email ?? '' : c.email ? '(hidden)' : '',
            c.rfm?.tier ? TIERS[c.rfm.tier as Tier]?.label ?? c.rfm.tier : '',
            s.ordersCount ?? 0, (s.totalSpent ?? 0).toFixed(2), (s.aov ?? 0).toFixed(2),
            date(s.firstOrderAt), date(s.lastOrderAt),
            s.codOrders ?? 0, s.rtoOrders ?? 0, s.returnedOrders ?? 0, s.discountedOrders ?? 0, c.shop,
          ]));
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      } finally {
        await cursor.close().catch(() => {});
      }
    },
  });
  return new Response(body, { headers: csvHeaders(opts.filename) });
}
