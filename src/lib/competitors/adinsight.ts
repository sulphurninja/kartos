import 'server-only';
import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { generateStructured } from '@/lib/ai/claude';
import { AD_ANGLES, OFFER_KINDS, type AdAnalysis, type ICompetitorAd } from '@/models/CompetitorAd';

/**
 * Claude's read of one competitor ad: the creative (first image or video
 * frame) plus its copy. Facts only come from the ad itself; anything the ad
 * does not show is null rather than guessed.
 */
const Schema = z.object({
  hook: z.string().describe('The opening promise or line that stops the scroll, in under 15 words, quoted or closely paraphrased from the ad.'),
  angle: z.enum(AD_ANGLES).describe('The main persuasion angle.'),
  offer: z.object({
    kind: z.enum(OFFER_KINDS).describe('The deal type shown in the image or copy. "none" when there is no deal.'),
    text: z.string().nullable().describe('The offer exactly as the ad states it, e.g. "Flat 40% off", "Buy 1 Get 1". Null when none.'),
    percent: z.number().nullable().describe('The headline percentage off when stated, else null. "Up to 60%" is 60.'),
  }),
  product: z.string().nullable().describe('The product or range advertised, null if unclear.'),
  audience: z.string().describe('Who the ad speaks to, in under 12 words.'),
  whyItWorks: z.string().describe('Why this ad likely performs, in 1–2 sentences: the specific mechanism (proof, urgency, demo, price anchor...), not generic praise.'),
  counterIdea: z.string().describe('One concrete idea for how a rival D2C brand could answer this ad without copying it, in 1–2 sentences.'),
  language: z.string().describe('Language of the copy: English, Hinglish, Hindi, or another.'),
});

const SYSTEM = `You analyse Facebook and Instagram ads that Indian D2C brands run, for a competing brand's growth team.
Read the creative and the copy. Report only what the ad shows; when something is not visible, use null or "none" instead of guessing.
Be specific and brief. Write in plain English.`;

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

/** Download the creative ourselves (Meta's CDN links are short-lived) and pass it inline. */
async function imageBlock(url: string): Promise<Anthropic.Messages.ImageBlockParam | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim();
    if (!IMAGE_TYPES.has(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 4_500_000) return null;
    return { type: 'image', source: { type: 'base64', media_type: type as 'image/jpeg', data: buf.toString('base64') } };
  } catch {
    return null;
  }
}

export async function analyzeAd(workspaceId: string, brand: string, ad: Pick<ICompetitorAd, 'format' | 'body' | 'title' | 'cta' | 'linkUrl' | 'images' | 'videoPreview' | 'startedAt' | 'variants' | 'cards'>): Promise<AdAnalysis> {
  const visual = ad.videoPreview ?? ad.images[0];
  const img = visual ? await imageBlock(visual) : null;
  const facts = [
    `Brand: ${brand}`,
    `Format: ${ad.format}${ad.format === 'VIDEO' ? ' (the image is the video’s first frame)' : ''}${ad.cards > 1 ? `, ${ad.cards} cards` : ''}`,
    ad.startedAt ? `Running since: ${ad.startedAt.toISOString().slice(0, 10)}` : undefined,
    ad.variants > 1 ? `Variants Meta grouped with it: ${ad.variants}` : undefined,
    ad.title ? `Headline: ${ad.title}` : undefined,
    ad.body ? `Primary text: ${ad.body.slice(0, 1500)}` : 'Primary text: (none)',
    ad.cta ? `Button: ${ad.cta}` : undefined,
    ad.linkUrl ? `Links to: ${ad.linkUrl.slice(0, 200)}` : undefined,
    img ? undefined : 'The creative could not be loaded; judge from the copy only.',
  ].filter(Boolean).join('\n');
  const out = await generateStructured(workspaceId, {
    system: SYSTEM,
    prompt: img ? [img, { type: 'text', text: facts }] : facts,
    schema: Schema,
    effort: 'low',
    maxTokens: 1500,
  });
  return out;
}
