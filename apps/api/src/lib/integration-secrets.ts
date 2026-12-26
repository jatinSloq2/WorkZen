import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { env } from '../config/env';
import { AppError } from './errors';

/**
 * AES-256-GCM for integration secrets (tokens, signing secrets), the same scheme as
 * lib/secret-box.ts but with its own key, INTEGRATION_ENCRYPTION_KEY. `context` is authenticated
 * and not stored, so a value copied onto another row or workspace refuses to decrypt.
 */
const VERSION = 'v1';

function key(): Buffer {
  if (!env.INTEGRATION_ENCRYPTION_KEY) {
    throw new AppError(503, 'INTEGRATIONS_NOT_CONFIGURED', 'Integrations are not set up on this server');
  }
  return env.INTEGRATION_ENCRYPTION_KEY;
}

export function sealIntegrationSecret(plain: string, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [VERSION, ...[iv, cipher.getAuthTag(), body].map((b) => b.toString('base64url'))].join('.');
}

export function openIntegrationSecret(stored: string, context: string): string {
  const [version, iv, tag, body] = stored.split('.');
  if (version !== VERSION || !iv || !tag || body === undefined) throw new Error('Unreadable secret');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'), {
    authTagLength: 16,
  });
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
}
