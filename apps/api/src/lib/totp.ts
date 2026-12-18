import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { TWO_FACTOR_DIGITS, TWO_FACTOR_PERIOD_SECONDS } from '@work/shared';

// RFC 6238 time-based one-time passwords (HMAC-SHA1, 6 digits, 30-second steps), which is what
// Google Authenticator, Authy, 1Password and Microsoft Authenticator all implement. Pure
// functions only: the time comes in as an argument, so every rule here can be unit tested.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.replace(/[\s=-]/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index === -1) throw new Error('Not a base32 string');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new 160-bit secret, base32 (32 characters), as authenticator apps expect. */
export const generateTotpSecret = (): string => base32Encode(randomBytes(20));

/** The 30-second step a moment falls in. */
export const totpStep = (timeMs: number): number =>
  Math.floor(timeMs / 1000 / TWO_FACTOR_PERIOD_SECONDS);

function hotp(key: Buffer, counter: number): string {
  const message = Buffer.alloc(8);
  message.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  message.writeUInt32BE(counter >>> 0, 4);
  const hmac = createHmac('sha1', key).update(message).digest();
  const offset = hmac[hmac.length - 1]! & 15;
  const binary =
    ((hmac[offset]! & 127) << 24) |
    (hmac[offset + 1]! << 16) |
    (hmac[offset + 2]! << 8) |
    hmac[offset + 3]!;
  return String(binary % 10 ** TWO_FACTOR_DIGITS).padStart(TWO_FACTOR_DIGITS, '0');
}

/** The code an authenticator shows for `secret` at `timeMs`. */
export const totpAt = (secret: string, timeMs: number): string =>
  hotp(base32Decode(secret), totpStep(timeMs));

export type TotpCheck =
  | { valid: true; step: number }
  | { valid: false; reason: 'invalid' | 'replayed' };

/**
 * Checks a code against the steps from `window` before to `window` after the current one (one
 * step either side by default, to forgive a slow clock). A step at or below `lastUsedStep` has
 * been accepted already, so a code from it is a replay even though it is correct. Every step is
 * compared, in constant time, before the answer is chosen.
 */
export function verifyTotp(input: {
  secret: string;
  code: string;
  nowMs: number;
  lastUsedStep: number | null;
  window?: number;
}): TotpCheck {
  const window = input.window ?? 1;
  const code = input.code.replace(/\s/g, '');
  if (!new RegExp(`^\\d{${TWO_FACTOR_DIGITS}}$`).test(code)) {
    return { valid: false, reason: 'invalid' };
  }

  const key = base32Decode(input.secret);
  const given = Buffer.from(code);
  const current = totpStep(input.nowMs);
  let matched: number | null = null;
  for (let step = current - window; step <= current + window; step++) {
    const expected = Buffer.from(hotp(key, step));
    if (timingSafeEqual(expected, given) && (matched === null || step > matched)) matched = step;
  }
  if (matched === null) return { valid: false, reason: 'invalid' };
  if (input.lastUsedStep !== null && matched <= input.lastUsedStep) {
    return { valid: false, reason: 'replayed' };
  }
  return { valid: true, step: matched };
}

/** The otpauth:// link a QR code carries. */
export function otpauthUri(input: { secret: string; issuer: string; accountName: string }): string {
  const label = `${encodeURIComponent(input.issuer)}:${encodeURIComponent(input.accountName)}`;
  const query = new URLSearchParams({
    secret: input.secret,
    issuer: input.issuer,
    algorithm: 'SHA1',
    digits: String(TWO_FACTOR_DIGITS),
    period: String(TWO_FACTOR_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}
