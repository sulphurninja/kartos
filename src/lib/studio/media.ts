import 'server-only';
import { randomBytes } from 'crypto';
import type mongoose from 'mongoose';
import type { ImageInput } from '@/lib/ai/openai';
import Media from '@/models/Media';

/** Fetch an image to pass to the image model as a reference. Null if it is gone or not an image. */
export async function downloadImage(url: string, name: string): Promise<ImageInput | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return null;
    const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim();
    if (!/^image\/(jpeg|png|webp)$/.test(type)) return null;
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length > 20_000_000) return null;
    return { data, type, name: `${name}.${type.split('/')[1]}` };
  } catch {
    return null;
  }
}

export const appBase = () => (process.env.APP_URL ?? 'http://localhost:3100').replace(/\/$/, '');

/** Store a generated file and return its public URL plus key. */
export async function saveMedia(ws: mongoose.Types.ObjectId, contentType: string, data: Buffer): Promise<{ url: string; key: string }> {
  const key = randomBytes(32).toString('base64url');
  await Media.create({ workspaceId: ws, key, contentType, bytes: data.length, data });
  return { url: `${appBase()}/api/media/${key}`, key };
}
