import { createHmac, timingSafeEqual } from 'node:crypto';

/** HMAC SHA-256 of the raw request body, as lowercase hex. */
export const signBody = (rawBody: Buffer | string, secret: string): string =>
  createHmac('sha256', secret).update(rawBody).digest('hex');

/**
 * Checks a webhook signature over the RAW bytes, in constant time.
 * A missing, malformed or wrong signature is simply false.
 */
export function verifySignature(
  rawBody: Buffer,
  signature: string | undefined,
  secret: string,
): boolean {
  if (!signature || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  const given = Buffer.from(signature, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}
