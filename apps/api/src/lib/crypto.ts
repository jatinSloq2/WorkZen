import { createHash, randomBytes } from 'node:crypto';

/** 256 bits of randomness, URL-safe. Used for session cookies and emailed links. */
export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Tokens are high-entropy, so a plain SHA-256 is enough. Only the hash is stored. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
