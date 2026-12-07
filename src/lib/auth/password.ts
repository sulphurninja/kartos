import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'crypto';
import { promisify } from 'util';

/**
 * Password hashing for accounts an admin creates by hand (e.g. a reviewer
 * who does not sign in with Google or Zaptick). scrypt with a random salt;
 * stored as "scrypt$<salt>$<hash>", both base64.
 */
const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, keylen: number) => Promise<Buffer>;
const KEYLEN = 64;

export async function hashPassword(password: string): Promise<string> {
  if (password.length < 10) throw new Error('Use at least 10 characters.');
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, KEYLEN);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string | undefined | null): Promise<boolean> {
  const [algo, saltB64, hashB64] = (stored ?? '').split('$');
  // Hash anyway when there is no account, so a wrong email and a wrong password take the same time.
  const salt = algo === 'scrypt' && saltB64 ? Buffer.from(saltB64, 'base64') : randomBytes(16);
  const expected = algo === 'scrypt' && hashB64 ? Buffer.from(hashB64, 'base64') : randomBytes(KEYLEN);
  const actual = await scrypt(password, salt, KEYLEN);
  return algo === 'scrypt' && actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** A readable random password, e.g. "kx7m-p2qe-9vta-hr4w" (~80 bits). */
export function generatePassword(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(16);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
  return chars.match(/.{4}/g)!.join('-');
}
