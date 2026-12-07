import 'server-only';
import OpenAI, { toFile } from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import type Anthropic from '@anthropic-ai/sdk';
import type { z } from 'zod';

/**
 * OpenAI access, from the platform key in OPENAI_API_KEY. Two jobs:
 *  - structured text, as a fallback when Claude is not set up or unavailable
 *    (see generateStructured in ./claude);
 *  - image generation for Studio's "Recreate as our ad".
 * Models are overridable per deployment.
 */
export const OPENAI_TEXT_MODEL = process.env.OPENAI_TEXT_MODEL || 'gpt-5.5';
export const OPENAI_IMAGE_MODEL = process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2';

let client: OpenAI | null | undefined;
export function getOpenAI(): OpenAI | null {
  if (client === undefined) client = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;
  return client;
}

export const openaiAvailable = () => !!process.env.OPENAI_API_KEY;

type Blocks = Anthropic.Messages.MessageParam['content'];

/** Anthropic-style content (text + base64 images) → Responses API input content. */
function toInput(prompt: string | Blocks): OpenAI.Responses.ResponseInputMessageContentList {
  if (typeof prompt === 'string') return [{ type: 'input_text', text: prompt }];
  const out: OpenAI.Responses.ResponseInputMessageContentList = [];
  for (const b of prompt) {
    if (b.type === 'text') out.push({ type: 'input_text', text: b.text });
    else if (b.type === 'image' && b.source.type === 'base64') out.push({ type: 'input_image', detail: 'auto', image_url: `data:${b.source.media_type};base64,${b.source.data}` });
    else if (b.type === 'image' && b.source.type === 'url') out.push({ type: 'input_image', detail: 'auto', image_url: b.source.url });
  }
  return out;
}

export async function structuredOpenAI<S extends z.ZodType>(opts: {
  system: string;
  prompt: string | Blocks;
  schema: S;
  maxTokens?: number;
  effort?: 'low' | 'medium' | 'high';
}): Promise<z.infer<S>> {
  const ai = getOpenAI();
  if (!ai) throw new Error('OPENAI_API_KEY is not set.');
  const res = await ai.responses.parse({
    model: OPENAI_TEXT_MODEL,
    instructions: opts.system,
    input: [{ role: 'user', content: toInput(opts.prompt) }],
    text: { format: zodTextFormat(opts.schema as never, 'result') },
    reasoning: { effort: opts.effort ?? 'low' },
    max_output_tokens: Math.max(opts.maxTokens ?? 8000, 4000),
  });
  if (res.output_parsed == null) throw new Error('The AI response could not be read. Please try again.');
  return res.output_parsed as z.infer<S>;
}

export interface ImageInput { data: Buffer; type: string; name: string }

/**
 * Generate one image from reference images and a prompt (images.edit), or
 * from the prompt alone. Returns JPEG bytes.
 */
/**
 * Generate (or, with reference images, edit) one image. With `onPartial`,
 * the image is streamed and each partial render is handed over as it lands,
 * so the UI can show the picture sharpening; if the model refuses to stream,
 * it falls back to a single call.
 */
export async function generateImage(opts: {
  prompt: string; images: ImageInput[]; size: '1024x1024' | '1024x1536' | '1536x1024'; quality?: 'medium' | 'high';
  onPartial?: (jpeg: Buffer, index: number) => Promise<void> | void;
}): Promise<Buffer> {
  const ai = getOpenAI();
  if (!ai) throw new Error('OPENAI_API_KEY is not set.');
  const common = { model: OPENAI_IMAGE_MODEL, prompt: opts.prompt, size: opts.size, quality: opts.quality ?? 'high', output_format: 'jpeg' as const, output_compression: 90, n: 1 };
  const files = async () => Promise.all(opts.images.map((i) => toFile(i.data, i.name, { type: i.type })));

  if (opts.onPartial) {
    try {
      const stream = opts.images.length
        ? await ai.images.edit({ ...common, image: await files(), stream: true, partial_images: 2 })
        : await ai.images.generate({ ...common, stream: true, partial_images: 2 });
      let final: string | undefined;
      for await (const ev of stream) {
        const e = ev as { type: string; b64_json?: string; partial_image_index?: number };
        if (!e.b64_json) continue;
        if (e.type.endsWith('partial_image')) {
          try { await opts.onPartial(Buffer.from(e.b64_json, 'base64'), e.partial_image_index ?? 0); } catch { /* a preview is never worth failing the job */ }
        } else if (e.type.endsWith('completed')) final = e.b64_json;
      }
      if (final) return Buffer.from(final, 'base64');
      throw new Error('The image model returned no image.');
    } catch (err) {
      // Only a refusal to stream falls back; credit, auth and content errors are real.
      const status = (err as { status?: number }).status;
      if (!(status === 400 && /stream|partial/i.test(err instanceof Error ? err.message : ''))) throw err;
    }
  }

  const res = opts.images.length
    ? await ai.images.edit({ ...common, image: await files() })
    : await ai.images.generate(common);
  const b64 = res.data?.[0]?.b64_json;
  if (!b64) throw new Error('The image model returned no image.');
  return Buffer.from(b64, 'base64');
}
