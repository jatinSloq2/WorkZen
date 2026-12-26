import { createHmac, timingSafeEqual } from 'node:crypto';

const keys = () => ({
  id: process.env.RAZORPAY_KEY_ID ?? '',
  secret: process.env.RAZORPAY_KEY_SECRET ?? '',
});

export const paymentsEnabled = () => !!keys().id && !!keys().secret;
export const keyId = () => keys().id;
export const keySecret = () => keys().secret;

/** Constant-time check of an HMAC-SHA256 hex signature. An empty secret never matches. */
export function validSignature(payload: string | Buffer, signature: string, secret: string) {
  if (!secret) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(payload).digest('hex'));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export async function razorpay<T>(path: string, body?: object): Promise<T> {
  const { id, secret } = keys();
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Razorpay ${path} answered ${res.status}`);
  return (await res.json()) as T;
}
