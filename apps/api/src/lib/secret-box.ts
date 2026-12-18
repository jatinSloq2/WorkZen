import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { env } from '../config/env';

// AES-256-GCM for secrets we must be able to read back (authenticator secrets), and a keyed
// hash for values we only ever compare (recovery codes). Both use TWO_FACTOR_ENCRYPTION_KEY.

const VERSION = 'v1';

/**
 * Encrypts `plain`. `context` is authenticated but not stored (we use the user id), so a stored
 * value copied onto another person's row refuses to decrypt. Output: v1.iv.tag.ciphertext.
 */
export function encryptSecret(plain: string, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', env.TWO_FACTOR_ENCRYPTION_KEY, iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [VERSION, b64(iv), b64(cipher.getAuthTag()), b64(body)].join('.');
}

export function decryptSecret(stored: string, context: string): string {
  const [version, iv, tag, body] = stored.split('.');
  if (version !== VERSION || !iv || !tag || !body) throw new Error('Unreadable secret');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    env.TWO_FACTOR_ENCRYPTION_KEY,
    Buffer.from(iv, 'base64url'),
  );
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  const plain = Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]);
  return plain.toString('utf8');
}

const b64 = (buffer: Buffer) => buffer.toString('base64url');

/**
 * A keyed hash for recovery codes. A recovery code has about 50 bits of entropy, so a plain
 * SHA-256 could be brute-forced from a stolen database; the key makes that useless without it.
 */
export function hashRecoveryCode(normalizedCode: string): string {
  return createHmac('sha256', env.TWO_FACTOR_ENCRYPTION_KEY)
    .update(`recovery-code:${normalizedCode}`)
    .digest('hex');
}
