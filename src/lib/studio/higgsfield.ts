import 'server-only';

/**
 * Higgsfield API client. Everything provider-specific lives in this file.
 *
 * Confirmed from docs.higgsfield.ai (Dec 2026):
 *   - Base https://api.higgsfield.ai; header `Authorization: Key <key_id>:<key_secret>`.
 *   - Submissions are async and return { status:"queued", request_id, status_url, cancel_url }.
 *   - GET /requests/{id}/status → status queued | in_progress | completed | failed | nsfw | canceled;
 *     completed images in `images[].url`, video in `video.url`; outputs expire (~7 days, `expires_at`).
 *   - Image: POST /higgsfield-ai/soul/standard { prompt, aspect_ratio, resolution, enhance_prompt,
 *     image_reference_url, batch_size: 1|4 }. image_reference_url guides the prompt; it is not a
 *     pixel-exact product reference.
 *   - Video: POST /bytedance/seedance-2.0/reference-to-video { prompt, duration 4–15, image_urls[1–9],
 *     resolution, aspect_ratio, generate_audio }. Needs at least one reference image.
 *   - Optional `Idempotency-Key` header on submissions.
 * Assumed: the exact `error` field name on failed status bodies (we read `error`, then `message`/`detail`).
 */
const BASE = 'https://api.higgsfield.ai';
export const IMAGE_MODEL = 'higgsfield-ai/soul/standard';
export const VIDEO_MODEL = 'bytedance/seedance-2.0/reference-to-video';

export type Aspect = '1:1' | '3:4' | '9:16' | '16:9';
export const ASPECT: Record<'square' | 'portrait' | 'story' | 'landscape', Aspect> = { square: '1:1', portrait: '3:4', story: '9:16', landscape: '16:9' };

export class HiggsfieldError extends Error {
  constructor(message: string, public status?: number) { super(message); }
}

export function authHeader(secrets: Record<string, string>): string {
  const key = secrets.apiKey?.trim();
  if (!key) throw new HiggsfieldError('Higgsfield is not connected. Add your API key in Integrations.');
  const secret = secrets.apiSecret?.trim();
  if (secret) return `Key ${key}:${secret}`;
  if (key.includes(':')) return `Key ${key}`;
  throw new HiggsfieldError('Higgsfield needs both the API key ID and the secret. Add the secret in Integrations.');
}

async function call<T>(auth: string, path: string, init: { method: 'GET' | 'POST'; body?: unknown; idempotencyKey?: string }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path.startsWith('http') ? path : `${BASE}${path}`, {
      method: init.method,
      headers: {
        Authorization: auth,
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.idempotencyKey ? { 'Idempotency-Key': init.idempotencyKey } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    throw new HiggsfieldError(`Could not reach Higgsfield (${err instanceof Error ? err.message : 'network error'}).`);
  }
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try { body = text ? JSON.parse(text) : {}; } catch { /* non-JSON error page */ }
  if (!res.ok) {
    const detail = typeof body.detail === 'string' ? body.detail
      : typeof body.message === 'string' ? body.message
        : typeof body.error === 'string' ? body.error
          : Array.isArray(body.detail) ? JSON.stringify(body.detail).slice(0, 300) : text.slice(0, 200);
    const prefix = res.status === 401 || res.status === 403 ? 'Higgsfield rejected the API key' : res.status === 402 ? 'Not enough Higgsfield credits' : res.status === 429 ? 'Higgsfield rate limit reached' : `Higgsfield returned ${res.status}`;
    throw new HiggsfieldError(detail ? `${prefix}: ${detail}` : prefix, res.status);
  }
  return body as T;
}

interface Submitted { request_id: string; status: string; status_url?: string }

export async function submitImage(auth: string, input: { prompt: string; aspect: Aspect; referenceUrl?: string; batch?: 1 | 4; idempotencyKey?: string }) {
  const r = await call<Submitted>(auth, `/${IMAGE_MODEL}`, {
    method: 'POST',
    idempotencyKey: input.idempotencyKey,
    body: {
      prompt: input.prompt.slice(0, 2000),
      aspect_ratio: input.aspect,
      resolution: '1080p',
      enhance_prompt: true,
      batch_size: input.batch ?? 1,
      ...(input.referenceUrl ? { image_reference_url: input.referenceUrl } : {}),
    },
  });
  if (!r.request_id) throw new HiggsfieldError('Higgsfield did not return a request id.');
  return { requestId: r.request_id, statusUrl: r.status_url, model: IMAGE_MODEL };
}

export async function submitVideo(auth: string, input: { prompt: string; aspect: Aspect; imageUrls: string[]; duration?: number; idempotencyKey?: string }) {
  if (!input.imageUrls.length) throw new HiggsfieldError('Video needs a product image as reference. Pick a product with a photo.');
  const r = await call<Submitted>(auth, `/${VIDEO_MODEL}`, {
    method: 'POST',
    idempotencyKey: input.idempotencyKey,
    body: {
      prompt: input.prompt.slice(0, 2000),
      duration: Math.min(15, Math.max(4, input.duration ?? 5)),
      image_urls: input.imageUrls.slice(0, 9),
      resolution: '720p',
      aspect_ratio: input.aspect,
      generate_audio: false,
    },
  });
  if (!r.request_id) throw new HiggsfieldError('Higgsfield did not return a request id.');
  return { requestId: r.request_id, statusUrl: r.status_url, model: VIDEO_MODEL };
}

export interface JobStatus {
  state: 'pending' | 'running' | 'done' | 'failed';
  urls: string[];
  error?: string;
  expiresAt?: Date;
}

/** Read a request's status. Only URLs from the response are used, never constructed. */
export async function getStatus(auth: string, requestId: string, statusUrl?: string): Promise<JobStatus> {
  const url = statusUrl && statusUrl.startsWith(`${BASE}/`) ? statusUrl : `/requests/${encodeURIComponent(requestId)}/status`;
  const b = await call<{
    status?: string; error?: unknown; message?: string; detail?: string; expires_at?: string;
    images?: Array<{ url?: string }>; video?: { url?: string }; videos?: Array<{ url?: string }>;
  }>(auth, url, { method: 'GET' });
  const urls = [
    ...(b.images ?? []).map((i) => i.url),
    b.video?.url,
    ...(b.videos ?? []).map((v) => v.url),
  ].filter((u): u is string => typeof u === 'string' && u.startsWith('http'));
  const expiresAt = b.expires_at ? new Date(b.expires_at) : undefined;
  switch (b.status) {
    case 'queued': return { state: 'pending', urls };
    case 'in_progress': return { state: 'running', urls };
    case 'completed':
      return urls.length ? { state: 'done', urls, expiresAt } : { state: 'failed', urls, error: 'Higgsfield finished but returned no file.' };
    case 'nsfw': return { state: 'failed', urls, error: 'Higgsfield’s content filter rejected this generation. Try a different brief.' };
    case 'canceled': return { state: 'failed', urls, error: 'The generation was cancelled.' };
    case 'failed': {
      const msg = typeof b.error === 'string' ? b.error : b.message ?? b.detail;
      return { state: 'failed', urls, error: msg ? `Higgsfield: ${msg}` : 'Higgsfield could not generate this.' };
    }
    default: return { state: 'pending', urls };
  }
}
