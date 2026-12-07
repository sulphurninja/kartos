import 'server-only';
import mongoose from 'mongoose';
import { dbConnect } from '@/lib/db';
import Offer from '@/models/Offer';
import Store from '@/models/Store';
import { adminGraphQL, assertNoUserErrors, ShopifyError } from '@/lib/shopify/admin';
import { OfferError, shopifyDiscountInput, uniqueCode, validateDiscount, type DiscountInput } from './code';

export { OfferError, uniqueCode, validateDiscount, type DiscountInput } from './code';

const oid = (id: string) => new mongoose.Types.ObjectId(id);

const BASIC_CREATE = /* GraphQL */ `
  mutation KartosDiscountBasicCreate($d: DiscountCodeBasicInput!) {
    discountCodeBasicCreate(basicCodeDiscount: $d) {
      codeDiscountNode { id }
      userErrors { field message }
    }
  }`;

const FREE_SHIPPING_CREATE = /* GraphQL */ `
  mutation KartosDiscountFreeShippingCreate($d: DiscountCodeFreeShippingInput!) {
    discountCodeFreeShippingCreate(freeShippingCodeDiscount: $d) {
      codeDiscountNode { id }
      userErrors { field message }
    }
  }`;

const DEACTIVATE = /* GraphQL */ `
  mutation KartosDiscountDeactivate($id: ID!) {
    discountCodeDeactivate(id: $id) {
      codeDiscountNode { id }
      userErrors { field message }
    }
  }`;

type Payload = { codeDiscountNode?: { id: string } | null; userErrors?: Array<{ field?: string[]; message: string }> } | null;

async function storeFor(workspaceId: string) {
  await dbConnect();
  const store = await Store.findOne({ workspaceId: oid(workspaceId), uninstalledAt: { $exists: false } }).select('shop').sort({ installedAt: 1 }).lean();
  if (!store) throw new OfferError('Connect your Shopify store to create discount codes.');
  return store.shop;
}

/**
 * Create a discount code in the workspace's Shopify store and record it as
 * an Offer. Codes are unique per store; on a clash the call fails with a
 * clear message (callers that just need "a code" should pass uniqueCode()).
 * If saving the Offer fails after Shopify accepted it, the Shopify discount
 * is deactivated again so nothing live is left untracked.
 */
export async function createShopifyDiscount(workspaceId: string, input: DiscountInput, userId?: string): Promise<{ offerId: string; code: string }> {
  const d = validateDiscount(input);
  const shop = await storeFor(workspaceId);
  const ws = oid(workspaceId);
  if (await Offer.exists({ workspaceId: ws, code: d.code })) throw new OfferError(`The code ${d.code} already exists. Pick another.`);

  const now = new Date();
  const startsAt = d.startsAt && d.startsAt > now ? d.startsAt : now;
  const vars = { d: shopifyDiscountInput(d, startsAt) };

  let shopifyId: string;
  try {
    if (d.kind === 'free_shipping') {
      const r = await adminGraphQL<{ discountCodeFreeShippingCreate: Payload }>(shop, FREE_SHIPPING_CREATE, vars);
      assertNoUserErrors(r.discountCodeFreeShippingCreate, 'Shopify rejected the discount');
      shopifyId = r.discountCodeFreeShippingCreate?.codeDiscountNode?.id ?? '';
    } else {
      const r = await adminGraphQL<{ discountCodeBasicCreate: Payload }>(shop, BASIC_CREATE, vars);
      assertNoUserErrors(r.discountCodeBasicCreate, 'Shopify rejected the discount');
      shopifyId = r.discountCodeBasicCreate?.codeDiscountNode?.id ?? '';
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/unique|already|taken/i.test(msg)) throw new OfferError(`The code ${d.code} is already used in Shopify. Pick another.`);
    if (/access|scope|denied|401|403/i.test(msg)) throw new OfferError('Shopify refused: reconnect the store to grant discount access.');
    throw err instanceof ShopifyError ? new OfferError(msg) : err;
  }
  if (!shopifyId) throw new OfferError('Shopify did not return the new discount.');

  try {
    const offer = await Offer.create({
      workspaceId: ws,
      shop,
      title: d.title,
      code: d.code,
      kind: d.kind,
      value: d.value,
      minSubtotal: d.minSubtotal || undefined,
      usageLimit: d.usageLimit || undefined,
      oncePerCustomer: !!d.oncePerCustomer,
      startsAt,
      endsAt: d.endsAt,
      shopifyId,
      status: startsAt > now ? 'scheduled' : 'active',
      purpose: d.purpose ?? 'general',
      ...(userId && mongoose.isValidObjectId(userId) ? { createdBy: oid(userId) } : {}),
    });
    return { offerId: String(offer._id), code: d.code };
  } catch (err) {
    await adminGraphQL(shop, DEACTIVATE, { id: shopifyId }).catch(() => undefined);
    if ((err as { code?: number }).code === 11000) throw new OfferError(`The code ${d.code} already exists. Pick another.`);
    throw err;
  }
}

/** Turn an offer off in Shopify and mark it disabled. Idempotent. */
export async function deactivateShopifyDiscount(workspaceId: string, offerId: string): Promise<{ code: string }> {
  await dbConnect();
  if (!mongoose.isValidObjectId(offerId)) throw new OfferError('Offer not found.');
  const offer = await Offer.findOne({ _id: oid(offerId), workspaceId: oid(workspaceId) });
  if (!offer) throw new OfferError('Offer not found.');
  if (offer.status === 'disabled') return { code: offer.code };
  if (offer.shopifyId) {
    try {
      const r = await adminGraphQL<{ discountCodeDeactivate: Payload }>(offer.shop, DEACTIVATE, { id: offer.shopifyId });
      assertNoUserErrors(r.discountCodeDeactivate, 'Shopify would not deactivate the discount');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Deleted in Shopify already: nothing live to turn off.
      if (!/not exist|not found|invalid id/i.test(msg)) throw new OfferError(msg);
    }
  }
  offer.status = 'disabled';
  offer.disabledAt = new Date();
  await offer.save();
  return { code: offer.code };
}

/** Convenience for journeys and loyalty: a single-use code with a generated name. */
export async function createSingleUseCode(
  workspaceId: string,
  opts: { prefix: string; kind: DiscountInput['kind']; value: number; purpose: NonNullable<DiscountInput['purpose']>; minSubtotal?: number; validDays?: number; title?: string },
  userId?: string,
): Promise<{ offerId: string; code: string }> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = uniqueCode(opts.prefix);
    try {
      return await createShopifyDiscount(workspaceId, {
        title: opts.title ?? `${opts.purpose} ${code}`,
        code,
        kind: opts.kind,
        value: opts.value,
        minSubtotal: opts.minSubtotal,
        usageLimit: 1,
        oncePerCustomer: true,
        endsAt: opts.validDays ? new Date(Date.now() + opts.validDays * 86_400_000) : undefined,
        purpose: opts.purpose,
      }, userId);
    } catch (err) {
      lastErr = err;
      if (!(err instanceof OfferError && /already/.test(err.message))) throw err;
    }
  }
  throw lastErr;
}
