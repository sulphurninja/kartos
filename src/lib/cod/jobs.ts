import 'server-only';
import { dbConnect } from '@/lib/db';
import Order from '@/models/Order';
import { getSettings } from '@/lib/settings';
import { expireOne, type CodOrderRow } from './confirm';

const HOUR = 3_600_000;
/** Orders handled per run, across all workspaces (each may call Shopify twice). */
const BATCH = 100;

/**
 * Every 15 minutes: COD orders still 'pending' after the workspace's
 * autoCancelHours become 'no_response' and get tagged in Shopify. If the
 * merchant turned on auto-cancel, they are also cancelled in Shopify.
 * autoCancelHours = 0 turns expiry off.
 */
export async function expireUnconfirmedCod(): Promise<string> {
  await dbConnect();
  const now = Date.now();
  const workspaceIds = await Order.distinct('workspaceId', {
    'codConfirmation.status': 'pending',
    'codConfirmation.at': { $lt: new Date(now - HOUR) },
  });

  let expired = 0;
  let cancelled = 0;
  let budget = BATCH;
  for (const wsId of workspaceIds) {
    if (budget <= 0) break;
    const workspaceId = String(wsId);
    const { cod } = await getSettings(workspaceId);
    const hours = Number(cod.autoCancelHours) || 0;
    if (hours <= 0) continue;
    const due = await Order.find({
      workspaceId: wsId,
      'codConfirmation.status': 'pending',
      'codConfirmation.at': { $lt: new Date(now - hours * HOUR) },
    })
      .sort({ 'codConfirmation.at': 1 })
      .limit(budget)
      .select('orderId shop orderName paymentMethod cancelledAt fulfillmentStatus codConfirmation total')
      .lean<CodOrderRow[]>();
    for (const o of due) {
      budget--;
      const r = await expireOne(workspaceId, o, !!cod.autoCancelUnconfirmed);
      if (r === 'expired') expired++;
      if (r === 'cancelled') { expired++; cancelled++; }
    }
  }
  return `${expired} no response, ${cancelled} cancelled`;
}
