import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Checkout from '@/models/Checkout';

export const dynamic = 'force-dynamic';

/**
 * Tracked recovery link: /r/<checkoutId> → the cart's own recovery URL
 * (Shopify's abandoned_checkout_url or GoKwik's abc link). One domain for
 * every source, so a single WhatsApp URL-button template works for both,
 * and each tap is counted for the recovery funnel.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const home = new URL('/', req.nextUrl.origin);
  if (!mongoose.isValidObjectId(id)) return NextResponse.redirect(home);

  await dbConnect();
  const c = await Checkout.findById(id).select('recoveryUrl shop clicks').lean();
  if (!c) return NextResponse.redirect(home);

  const now = new Date();
  // First tap adds a 'clicked' entry for the funnel; every tap is counted.
  if (!c.clicks) {
    await Checkout.updateOne({ _id: c._id, clicks: { $in: [null, 0] } }, {
      $push: { recovery: { $each: [{ step: 0, channel: 'whatsapp', sentAt: now, status: 'clicked' }], $slice: -20 } },
    }).catch(() => undefined);
  }
  await Checkout.updateOne({ _id: c._id }, { $inc: { clicks: 1 }, $set: { lastClickedAt: now } }).catch(() => undefined);

  const target = safeUrl(c.recoveryUrl) ?? (c.shop && c.shop.includes('.') ? `https://${c.shop}/cart` : null);
  return NextResponse.redirect(target ?? home, 302);
}

function safeUrl(u?: string): string | null {
  if (!u) return null;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}
