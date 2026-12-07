import 'server-only';
import { onCommerceEvent } from '@/lib/events';
import { advanceRuns, creditOrder, enterAutomations } from './engine';

/**
 * Journeys' reaction to commerce events. Registered once when events.ts
 * lazily imports this module. Every branch is idempotent: conversions are
 * credited once per order, runs are deduped per automation and subject.
 */
onCommerceEvent(async (e) => {
  if (e.type === 'cod_reply') {
    const { applyCodReply } = await import('@/lib/cod/confirm');
    await applyCodReply(e.workspaceId, { orderId: e.orderId, phone: e.phone, answer: e.answer, channel: 'whatsapp' });
    return;
  }
  // Convert first, so the order that just arrived stops recovery before anything new starts.
  if (e.type === 'order_placed') await creditOrder(e);
  const created = await enterAutomations(e);
  // Instant first steps (COD confirmation, order updates) shouldn't wait for the next tick.
  await advanceRuns(created);
});

export {};
