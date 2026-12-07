import 'server-only';
import mongoose from 'mongoose';
import { z } from 'zod';
import { dbConnect } from '@/lib/db';
import { accountLevelAiError, generateStructured } from '@/lib/ai/claude';
import { generateImage, OPENAI_IMAGE_MODEL, openaiAvailable, type ImageInput } from '@/lib/ai/openai';
import { getSettings, updateSettings } from '@/lib/settings';
import Competitor from '@/models/Competitor';
import CompetitorAd from '@/models/CompetitorAd';
import Creative, { type Format } from '@/models/Creative';
import Media from '@/models/Media';
import Product from '@/models/Product';
import Store from '@/models/Store';
import Workspace from '@/models/Workspace';
import { offerWithoutCode } from './offer';
import { downloadImage as download, saveMedia } from './media';

/**
 * "Recreate as our ad": turn a competitor's ad (usually a long-running
 * winner) into our ad.
 *
 * - close: a near-identical copy of their creative (same layout, scene,
 *   palette, type style and text structure) with our product, our brand and
 *   our words swapped in.
 * - fresh: the same insight with a new layout.
 *
 * Either way three things are never carried over: their logo and brand name,
 * their coupon codes, and the faces of the people in their ad (often paid
 * talent or celebrities); people are recast in the same pose and styling.
 * An offer appears only when the merchant typed one or confirmed they run the
 * same offer.
 */

const SIZE: Record<Format, '1024x1024' | '1024x1536' | '1536x1024'> = {
  square: '1024x1024', portrait: '1024x1536', story: '1024x1536', landscape: '1536x1024',
};

export type RecreateMode = 'close' | 'fresh';

const Plan = z.object({
  headline: z.string().describe('Main on-image line, our own wording. In close mode, mirror the length and structure of their headline.'),
  subline: z.string().nullable().describe('Supporting line, or null if the layout is cleaner without it (close mode: only if theirs has one).'),
  badge: z.string().nullable().describe('Offer badge, ONLY from the merchant’s direction or confirmed offer, copied faithfully, never a coupon code. Otherwise null.'),
  otherText: z.array(z.string()).max(4).describe('Close mode: other short on-image texts mirroring theirs (small tags, benefit chips, "Shop on the app"), rewritten for our brand. Empty in fresh mode.'),
  cta: z.string().describe('Short button text, e.g. "Shop now".'),
  scene: z.string().describe('3–4 sentences describing our creative: layout, background, lighting, props, people (if any) and where the product and each text sit. Close mode: describe their scene precisely with our product swapped in. Never name their brand.'),
  primaryText: z.string().describe('Facebook primary text to post with the image, 1–3 short lines, in our voice.'),
});

export interface RecreateRequest {
  competitorAdId: string;
  format: Format;
  mode?: RecreateMode;
  /** A synced Shopify product. */
  productId?: string;
  /** Or an uploaded product photo (no Shopify needed), with its name. */
  upload?: ImageInput;
  productName?: string;
  brandName?: string;
  /** The merchant confirmed they run the same offer as the competitor's ad. */
  sameOffer?: boolean;
  direction?: string;
}

/** Create the Creative now and return its id; the image is generated in `runRecreate` (call it in after()). */
export async function startRecreate(workspaceId: string, userId: string, req: RecreateRequest): Promise<string> {
  if (!openaiAvailable()) throw new Error('Image generation needs the platform OPENAI_API_KEY.');
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(workspaceId);
  if (!mongoose.isValidObjectId(req.competitorAdId)) throw new Error('That ad no longer exists.');
  const ad = await CompetitorAd.findOne({ _id: req.competitorAdId, workspaceId: ws }).select('competitorId').lean();
  if (!ad) throw new Error('That ad no longer exists.');
  const product = req.productId ? await Product.findOne({ workspaceId: ws, productId: req.productId }).select('productId title image').lean() : null;
  if (req.productId && !product) throw new Error('That product is no longer in your catalogue.');
  if (req.upload && !req.productName?.trim()) throw new Error('Give the product a name, so the ad copy can talk about it.');

  // The brand on the ad must be real: typed by the merchant, saved before, or the connected store's name.
  const [settings, store] = await Promise.all([getSettings(workspaceId), Store.findOne({ workspaceId: ws, uninstalledAt: { $exists: false } }).select('name').lean()]);
  const brand = req.brandName?.trim() || settings.brand?.name || store?.name;
  if (!brand) throw new Error('Enter your brand name.');
  if (!product && !req.upload && !store) throw new Error('Pick a product, or upload a photo of the product to put in the ad.');
  if (req.brandName?.trim() && req.brandName.trim() !== settings.brand?.name) await updateSettings(workspaceId, 'brand', { name: req.brandName.trim() });

  const uploadedUrl = req.upload ? (await saveMedia(ws, req.upload.type, req.upload.data)).url : undefined;
  const doc = await Creative.create({
    workspaceId: ws,
    kind: 'image',
    brief: req.mode === 'fresh' ? 'Making our own take on a competitor ad…' : 'Recreating a competitor ad for our brand…',
    productId: product?.productId,
    productTitle: product?.title ?? req.productName?.trim(),
    productImage: product?.image ?? uploadedUrl,
    competitorId: ad.competitorId,
    source: `cad:${req.competitorAdId}`,
    format: req.format,
    status: 'generating',
    progress: { stage: 'reading', at: new Date() },
    provider: 'openai',
    providerModel: OPENAI_IMAGE_MODEL,
    createdBy: new mongoose.Types.ObjectId(userId),
  });
  return String(doc._id);
}

/** A failure the merchant can act on, in their words. */
export function recreateErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/no credits|credit balance|billing|quota/i.test(message)) return 'The AI credits on the platform account have run out. Top up OpenAI billing, then try again.';
  if (accountLevelAiError(err)) return 'The AI service is unavailable right now. Try again in a few minutes.';
  if (/safety|moderation|content policy/i.test(message)) return 'The image model declined this one. Try “Fresh take”, or a different product photo.';
  return message.slice(0, 400);
}

export async function runRecreate(workspaceId: string, creativeId: string, req: RecreateRequest): Promise<void> {
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(workspaceId);
  const mode: RecreateMode = req.mode ?? 'close';
  const stage = (s: NonNullable<import('@/models/Creative').ICreative['progress']>['stage'], extra: Record<string, unknown> = {}) =>
    Creative.updateOne({ _id: creativeId }, { $set: { 'progress.stage': s, 'progress.at': new Date(), ...extra } });
  const previews: string[] = [];
  try {
    await stage('reading');
    const [ad, settings, workspace, store] = await Promise.all([
      CompetitorAd.findOne({ _id: req.competitorAdId, workspaceId: ws }).lean(),
      getSettings(workspaceId),
      Workspace.findById(ws).select('name').lean(),
      Store.findOne({ workspaceId: ws, uninstalledAt: { $exists: false } }).select('name').lean(),
    ]);
    if (!ad) throw new Error('That ad no longer exists.');
    const [comp, product] = await Promise.all([
      Competitor.findById(ad.competitorId).select('name').lean(),
      req.productId ? Product.findOne({ workspaceId: ws, productId: req.productId }).select('title description price productType image').lean() : null,
    ]);
    const brand = req.brandName?.trim() || settings.brand?.name || store?.name || workspace?.name?.replace(/['’]s workspace$/i, '') || 'our brand';
    const colors = settings.brand?.colors?.filter(Boolean).slice(0, 4) ?? [];
    const productTitle = product?.title ?? req.productName?.trim();

    const refUrl = ad.images[0] ?? ad.videoPreview;
    const [refImg, productImg] = await Promise.all([
      refUrl ? download(refUrl, 'reference') : null,
      req.upload ?? (product?.image ? download(product.image, 'product') : null),
    ]);
    if (mode === 'close' && !refImg) throw new Error('Their ad image has expired on Meta. Run “Check ads now” on this competitor, then try again.');

    const an = ad.analysis;
    const theirOffer = an?.offer?.text ? offerWithoutCode(an.offer.text) : '';
    const offerLine = req.direction?.trim()
      ? `Merchant direction (follow it; any offer must come from here): ${req.direction.trim().slice(0, 500)}`
      : req.sameOffer && theirOffer
        ? `We run the same offer: "${theirOffer}". Use it as the badge, without any coupon code.`
        : 'We have no offer in this ad: show no discount, deal or coupon.';
    const facts = [
      `Our brand: ${brand}.${settings.brand?.voice ? ` Voice: ${settings.brand.voice}.` : ''}${settings.brand?.audience ? ` Audience: ${settings.brand.audience}.` : ''}${settings.brand?.usp ? ` USP: ${settings.brand.usp}.` : ''}`,
      product ? `Our product: ${product.title}${product.productType ? ` (${product.productType})` : ''}, ₹${product.price}. ${(product.description ?? '').replace(/<[^>]+>/g, ' ').slice(0, 400)}`
        : productTitle ? `Our product: ${productTitle}.` : 'No specific product: a brand-level ad.',
      `Competitor ad (${comp?.name ?? 'a competitor'}, ${ad.format}${ad.startedAt ? `, running since ${ad.startedAt.toISOString().slice(0, 10)}` : ''}):`,
      an ? `Hook "${an.hook}". Angle: ${an.angle.replace(/_/g, ' ')}. Why it works: ${an.whyItWorks}` : '',
      ad.title || ad.body ? `Their copy: ${[ad.title, ad.body].filter(Boolean).join(' | ').slice(0, 500)}` : '',
      offerLine,
      `Mode: ${mode === 'close' ? 'CLOSE COPY' : 'FRESH TAKE'}.`,
    ].filter(Boolean).join('\n');

    const system = mode === 'close'
      ? `You art-direct static Meta ads for Indian D2C brands. Recreate the competitor's ad (attached image) as closely as possible for our brand: the same layout and composition, background and scene, lighting, colour palette, typography style, text placement and hierarchy, and the same number of text elements. Rewrite each text element with the same structure and length, for our brand and product.
Swap in our product (adapting any product-specific visuals, like lip swatches for a lipstick, to what our product is) and our brand name. Never use the competitor's name, logo, slogans or coupon codes. If people appear, describe different people in the same pose, styling and expression. Never invent offers, prices, claims, ratings or certifications that are not in the facts.`
      : `You art-direct static Meta ads for Indian D2C brands. Turn a competitor's proven ad into an original ad for our brand: the same underlying insight with a new layout, our product, our words and our look.
Never use the competitor's name, slogans or wording. Never invent offers, prices, claims, ratings or certifications that are not in the facts.`;

    await stage('writing');
    const plan = await generateStructured(workspaceId, {
      system,
      prompt: refImg ? [{ type: 'image', source: { type: 'base64', media_type: refImg.type as 'image/jpeg', data: refImg.data.toString('base64') } }, { type: 'text', text: facts }] : facts,
      schema: Plan,
      effort: 'medium',
      maxTokens: 2500,
    });

    // The copy is ready before the picture: show it while the image renders.
    await stage('painting', { output: { variants: [{ label: 'Post with it', primaryText: plan.primaryText, headline: plan.headline, description: plan.subline ?? undefined, cta: plan.cta }] } });
    const textLines = [
      `Headline: "${plan.headline}"`,
      plan.subline ? `Supporting line: "${plan.subline}"` : '',
      plan.badge ? `Offer badge: "${plan.badge}"` : '',
      ...(mode === 'close' ? plan.otherText.map((t) => `Small text: "${t}"`) : []),
      `Button: "${plan.cta}"`,
    ].filter(Boolean).join('. ');
    const images: ImageInput[] = [];
    const roles: string[] = [];
    if (refImg) {
      images.push(refImg);
      roles.push(mode === 'close'
        ? `Image ${images.length} is the competitor ad to recreate. Match its layout, composition, camera angle, background, lighting, colour palette, typography style and text placement as closely as possible. Replace their product with ours and their brand with ours. Do NOT reproduce their logo, brand name, packaging, coupon codes or the faces of any people in it: if people appear, show different people in the same pose, styling and expression.`
        : `Image ${images.length} is a competitor's ad. Use it ONLY as loose inspiration for mood. Do NOT reproduce its logo, brand name, packaging, product, people or any of its words.`);
    }
    if (productImg) {
      images.push(productImg);
      roles.push(`Image ${images.length} is our product${productTitle ? `, ${productTitle}` : ''}. It REPLACES their product everywhere in the ad, even if it is a different kind of product: show this exact product faithfully (same shape, colours, packaging and label). Never draw their product with our name on it, and do not redesign or rename ours.`);
    }
    const prompt = [
      `A polished, scroll-stopping static Meta ad for ${brand}, an Indian D2C brand.`,
      ...roles,
      plan.scene,
      `On-image text, spelled exactly, crisp and legible: ${textLines}. Brand name shown: "${brand}", as a clean wordmark of its own: never in the competitor's logo font, colours or style. No other words, no competitor names, no coupon codes, no fake ratings or certifications.`,
      colors.length && mode === 'fresh' ? `Use our brand colours: ${colors.join(', ')}.` : '',
      'Photographic quality, clean modern design, strong focal point, safe margins for Meta placements.',
    ].filter(Boolean).join('\n');

    const jpeg = await generateImage({
      prompt, images, size: SIZE[req.format], quality: 'high',
      onPartial: async (partial) => {
        const saved = await saveMedia(ws, 'image/jpeg', partial);
        previews.push(saved.key);
        await stage('painting', { 'progress.preview': saved.url });
      },
    });
    await stage('finishing');
    const { url } = await saveMedia(ws, 'image/jpeg', jpeg);
    await Creative.updateOne({ _id: creativeId }, {
      $set: {
        status: 'ready',
        brief: prompt,
        angle: an?.angle,
        output: { urls: [url], variants: [{ label: 'Post with it', primaryText: plan.primaryText, headline: plan.headline, description: plan.subline ?? undefined, cta: plan.cta }] },
      },
    });
  } catch (err) {
    console.error('[recreate]', creativeId, err);
    await Creative.updateOne({ _id: creativeId }, { $set: { status: 'failed', error: recreateErrorMessage(err) } });
  } finally {
    // Partial renders only matter while the image is being made.
    if (previews.length) {
      await Media.deleteMany({ key: { $in: previews } }).catch(() => undefined);
      await Creative.updateOne({ _id: creativeId }, { $unset: { 'progress.preview': 1 } }).catch(() => undefined);
    }
  }
}
