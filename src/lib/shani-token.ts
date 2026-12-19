// ============================
// RADAR — personal token for Shani
// ============================
// Shani (the laptop assistant in the BEN10 repo) reads one person's matches and today's queue with this token, so
// it never needs the Supabase service-role key. Only the token's SHA-256 is kept here; the token stays on the laptop.
// Off until both SHANI_TOKEN_SHA256 and SHANI_USER_ID are set.

import { createHash, timingSafeEqual } from 'node:crypto';
import { readEnv } from '@/lib/env';

/** The user a `Bearer <token>` header stands for, or null. Constant-time compare; tokens under 32 characters never pass. */
export function tokenUser(
  header: string | null,
  hash: string | null = readEnv('SHANI_TOKEN_SHA256'),
  userId: string | null = readEnv('SHANI_USER_ID'),
): string | null {
  if (!hash || !userId || !header?.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  if (token.length < 32 || !/^[0-9a-f]{64}$/i.test(hash)) return null;
  const got = createHash('sha256').update(token).digest();
  return timingSafeEqual(got, Buffer.from(hash, 'hex')) ? userId : null;
}
