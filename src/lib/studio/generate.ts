import 'server-only';
import mongoose from 'mongoose';
import { z } from 'zod';
import { dbConnect } from '@/lib/db';
import { generateStructured } from '@/lib/ai/claude';
import { generateImage, OPENAI_IMAGE_MODEL, openaiAvailable, type ImageInput } from '@/lib/ai/openai';
import { getCredentials } from '@/lib/integrations/store';
import { getSettings } from '@/lib/settings';
import { positionCatalog } from '@/lib/competitors/match';
import { formatInr } from '@/lib/format';
import Creative, { type CopyVariant, type Format } from '@/models/Creative';
import Product from '@/models/Product';
import Competitor from '@/models/Competitor';
import Workspace from '@/models/Workspace';
import { ASPECT, authHeader, submitImage, submitVideo } from './higgsfield';
import { downloadImage, saveMedia } from './media';
import { buildCopyPrompt, buildMediaPrompt, copySystemPrompt, type Angle, type Channel, type Lang } from './prompt';

/**
 * Studio generation. Copy is synchronous (structured output) and saved as
 * one Creative with 3–5 variants. Images are made with OpenAI's image model
 * on the platform key (run in after()); videos are submitted to Higgsfield
 * and finished by `pollCreativeJobs`. Without a platform OpenAI key, images
 * fall back to Higgsfield.
 */

const COPY_SCHEMAS = {
  meta_ad: z.object({ variants: z.array(z.object({ label: z.string(), primaryText: z.string(), headline: z.string(), description: z.string(), cta: z.string() })) }),
  whatsapp: z.object({ variants: z.array(z.object({ label: z.string(), message: z.string(), cta: z.string() })) }),
  pdp_bullets: z.object({ variants: z.array(z.object({ label: z.string(), headline: z.string(), bullets: z.array(z.string()) })) }),
} as const;

async function loadProduct(ws: mongoose.Types.ObjectId, productId?: string) {
  if (!productId) return null;
  return Product.findOne({ workspaceId: ws, productId }).select('productId title description price compareAtPrice productType tags image images').lean();
}

/** A short, factual competitor summary for the prompt. */
async function competitorContext(ws: mongoose.Types.ObjectId, competitorId: string | undefined, product: { title: string; productType?: string; price: number } | null) {
  if (!competitorId || !mongoose.isValidObjectId(competitorId)) return { id: undefined, note: '' };
  const c = await Competitor.findOne({ _id: competitorId, workspaceId: ws }).select('name domain stats products').lean();
  if (!c) return { id: undefined, note: '' };
  const parts: string[] = [];
  if (c.stats?.products) parts.push(`A competing brand sells ${c.stats.products} products at a median ${formatInr(c.stats.medianPrice)}, ${Math.round(c.stats.onSaleShare * 100)}% of them on sale.`);
  if (product) {
    const [pos] = positionCatalog([{ id: 'x', title: product.title, productType: product.productType, price: product.price }], c.products.map((p) => ({ id: p.id, title: p.title, productType: p.productType, minPrice: p.minPrice, compareAt: p.compareAt, available: p.available, handle: p.handle })));
    if (pos?.matches.length) {
      parts.push(`Their closest products: ${pos.matches.slice(0, 3).map((m) => `${m.title} at ${formatInr(m.minPrice)}${m.compareAt ? ` (was ${formatInr(m.compareAt)})` : ''}${m.available ? '' : ', sold out'}`).join('; ')}.`);
      if (pos.gap != null) parts.push(`Our price is ${Math.abs(Math.round(pos.gap * 100))}% ${pos.gap > 0 ? 'higher' : 'lower'} than their median for comparable products.`);
    }
  }
  return { id: c._id, note: parts.join(' ') };
}

export interface CopyRequest {
  productId?: string;
  freeText?: string;
  angle: Angle;
  channel: Channel;
  language: Lang;
  count: number;
  competitorId?: string;
  competitorNote?: string;
  occasion?: string;
  source?: string;
  replacing?: { name: string; headline?: string; body?: string };
}

export async function generateCopy(workspaceId: string, userId: string, req: CopyRequest) {
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(workspaceId);
  const [product, settings, workspace] = await Promise.all([loadProduct(ws, req.productId), getSettings(workspaceId), Workspace.findById(ws).select('name').lean()]);
  if (req.productId && !product) throw new Error('That product is no longer in your catalogue.');
  if (!product && !req.freeText?.trim()) throw new Error('Pick a product or describe what to write about.');
  const comp = await competitorContext(ws, req.competitorId, product ? { title: product.title, productType: product.productType, price: product.price } : null);
  const competitorNote = [req.competitorNote?.trim(), comp.note].filter(Boolean).join(' ');
  const count = Math.min(5, Math.max(3, req.count));

  const prompt = buildCopyPrompt({
    product: product ? { title: product.title, description: product.description, price: product.price, compareAtPrice: product.compareAtPrice, productType: product.productType, tags: product.tags } : undefined,
    freeText: req.freeText,
    angle: req.angle,
    channel: req.channel,
    language: req.language,
    count,
    brand: { name: workspace?.name, ...settings.brand },
    competitorNote: competitorNote || undefined,
    replacing: req.replacing,
    occasion: req.occasion,
  });

  const out = await generateStructured(workspaceId, {
    system: copySystemPrompt(),
    prompt,
    schema: COPY_SCHEMAS[req.channel],
    effort: 'low',
    maxTokens: 6000,
  });
  const variants = (out.variants as CopyVariant[]).slice(0, count);
  if (!variants.length) throw new Error('The AI returned no variants. Please try again.');

  const doc = await Creative.create({
    workspaceId: ws,
    kind: 'copy',
    channel: req.channel,
    language: req.language,
    angle: req.angle,
    brief: (req.freeText?.trim() || product?.title || '').slice(0, 2000),
    productId: product?.productId,
    productTitle: product?.title,
    productImage: product?.image,
    competitorId: comp.id,
    source: req.source,
    status: 'ready',
    provider: 'anthropic',
    providerModel: 'claude',
    output: { variants },
    createdBy: new mongoose.Types.ObjectId(userId),
  });
  return { id: String(doc._id), variants: variants.length };
}

export interface MediaRequest {
  kind: 'image' | 'video';
  productId?: string;
  referenceUrl?: string;
  direction?: string;
  angle?: Angle;
  format: Format;
  batch?: 1 | 4;
  duration?: number;
  source?: string;
}

/**
 * Submit an image or video job. The Creative is saved first, so a provider
 * error is stored on it and shown in the gallery rather than lost.
 */
export async function startMedia(workspaceId: string, userId: string, req: MediaRequest): Promise<{ id: string; ok: true; run?: () => Promise<void> } | { id: string; ok: false; error: string }> {
  await dbConnect();
  const ws = new mongoose.Types.ObjectId(workspaceId);
  const useOpenAi = req.kind === 'image' && openaiAvailable();
  const creds = useOpenAi ? null : await getCredentials(workspaceId, 'higgsfield');
  if (!useOpenAi && !creds) throw new Error(req.kind === 'video' ? 'Videos are made with Higgsfield. Add your Higgsfield API key in Integrations.' : 'Image generation is not set up on this server.');
  const [product, settings] = await Promise.all([loadProduct(ws, req.productId), getSettings(workspaceId)]);
  if (req.productId && !product) throw new Error('That product is no longer in your catalogue.');
  if (!product && !req.direction?.trim()) throw new Error('Pick a product or describe the scene.');

  const reference = req.referenceUrl?.trim() || product?.image || undefined;
  if (req.kind === 'video' && !reference) throw new Error('Video needs a product photo as a reference. Pick a product with an image, or paste an image URL.');
  const prompt = buildMediaPrompt({ kind: req.kind, productTitle: product?.title, productType: product?.productType, direction: req.direction, angle: req.angle, format: req.format, brandVoice: settings.brand.voice });

  if (useOpenAi) {
    const doc = await Creative.create({
      workspaceId: ws, kind: 'image', angle: req.angle, brief: prompt,
      productId: product?.productId, productTitle: product?.title, productImage: product?.image,
      source: req.source, format: req.format, status: 'generating', progress: { stage: 'painting', at: new Date() },
      provider: 'openai', providerModel: OPENAI_IMAGE_MODEL, createdBy: new mongoose.Types.ObjectId(userId),
    });
    const id = String(doc._id);
    return { id, ok: true, run: () => runOpenAiImage(ws, id, { prompt, reference, format: req.format, batch: req.batch ?? 1, productTitle: product?.title }) };
  }
  const auth = authHeader(creds!.secrets);

  const doc = await Creative.create({
    workspaceId: ws,
    kind: req.kind,
    angle: req.angle,
    brief: prompt,
    productId: product?.productId,
    productTitle: product?.title,
    productImage: product?.image,
    source: req.source,
    format: req.format,
    status: 'queued',
    provider: 'higgsfield',
    createdBy: new mongoose.Types.ObjectId(userId),
  });

  try {
    const aspect = ASPECT[req.format];
    const job = req.kind === 'image'
      ? await submitImage(auth, { prompt, aspect, referenceUrl: reference, batch: req.batch ?? 1, idempotencyKey: String(doc._id) })
      : await submitVideo(auth, { prompt, aspect, imageUrls: [reference!], duration: req.duration, idempotencyKey: String(doc._id) });
    await Creative.updateOne({ _id: doc._id }, { $set: { status: 'generating', providerJobId: job.requestId, statusUrl: job.statusUrl, providerModel: job.model } });
    return { id: String(doc._id), ok: true as const };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await Creative.updateOne({ _id: doc._id }, { $set: { status: 'failed', error: message } });
    return { id: String(doc._id), ok: false as const, error: message };
  }
}

const OPENAI_SIZE: Record<Format, '1024x1024' | '1024x1536' | '1536x1024'> = { square: '1024x1024', portrait: '1024x1536', story: '1024x1536', landscape: '1536x1024' };

/** Make Studio images with OpenAI. The product photo (or pasted URL) is the reference, so the product stays exact. */
async function runOpenAiImage(ws: mongoose.Types.ObjectId, creativeId: string, o: { prompt: string; reference?: string; format: Format; batch: number; productTitle?: string }) {
  try {
    const ref = o.reference ? await downloadImage(o.reference, 'product') : null;
    const images: ImageInput[] = ref ? [ref] : [];
    const prompt = ref ? `${o.prompt}
The attached image is the product${o.productTitle ? `, ${o.productTitle}` : ''}: show it exactly (same shape, colours, packaging and label).` : o.prompt;
    const jpegs = await Promise.all(Array.from({ length: Math.min(4, Math.max(1, o.batch)) }, () => generateImage({ prompt, images, size: OPENAI_SIZE[o.format], quality: 'high' })));
    const urls: string[] = [];
    for (const j of jpegs) urls.push((await saveMedia(ws, 'image/jpeg', j)).url);
    await Creative.updateOne({ _id: creativeId }, { $set: { status: 'ready', output: { urls } }, $unset: { progress: 1 } });
  } catch (err) {
    const { recreateErrorMessage } = await import('./recreate');
    await Creative.updateOne({ _id: creativeId }, { $set: { status: 'failed', error: recreateErrorMessage(err) }, $unset: { progress: 1 } });
  }
}
