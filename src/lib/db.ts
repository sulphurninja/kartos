import mongoose from 'mongoose';

const uri = process.env.MONGODB_URI;

type Cache = { conn: typeof mongoose | null; promise: Promise<typeof mongoose> | null };
const g = globalThis as unknown as { __kartosMongo?: Cache };
const cache: Cache = (g.__kartosMongo ??= { conn: null, promise: null });

export async function dbConnect(): Promise<typeof mongoose> {
  if (!uri) throw new Error('MONGODB_URI is not set');
  if (cache.conn) return cache.conn;
  cache.promise ??= mongoose.connect(uri, { bufferCommands: false });
  cache.conn = await cache.promise;
  return cache.conn;
}
