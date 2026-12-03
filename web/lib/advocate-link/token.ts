// The magic link's token. The link carries the token once; the database keeps only its keyed hash
// (HMAC-SHA256 with MAGIC_LINK_SECRET), so a copy of the table cannot be used to open a link.
import { createHmac, randomBytes } from 'node:crypto';
import { LinkError } from './errors';

/** 32 random bytes, base64url: 43 characters, no padding. */
export const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MIN_SECRET_LENGTH = 32;

export function newToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

export function isWellFormedToken(token: string): boolean {
  return TOKEN_PATTERN.test(token);
}

/** The keyed hash the database stores. Deterministic for one secret; a different secret gives another hash. */
export function hashToken(token: string, secret: string): string {
  if (!secret) throw new LinkError('secret_missing');
  if (secret.length < MIN_SECRET_LENGTH) throw new LinkError('secret_too_short');
  return createHmac('sha256', secret).update(token).digest('hex');
}
