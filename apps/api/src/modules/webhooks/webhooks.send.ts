import { createHmac } from 'node:crypto';
import { request } from 'node:https';
import type { LookupFunction } from 'node:net';
import { resolvePublic } from '../../lib/safe-url';

const TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 2048;

export const sign = (secret: string, timestamp: number, body: string) =>
  createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');

export type SendResult = { status: number; body: string };

/** Connects only to addresses that were just checked, so DNS cannot be swapped in between. */
async function post(target: string, headers: Record<string, string>, body: string): Promise<SendResult> {
  const url = new URL(target);
  if (url.protocol !== 'https:') throw new Error('Only https addresses are allowed');
  const addresses = await resolvePublic(url.hostname);
  const lookup = ((_host, options, callback) => {
    if (options.all) (callback as (e: null, a: typeof addresses) => void)(null, addresses);
    else callback(null, addresses[0]!.address, addresses[0]!.family);
  }) as LookupFunction;

  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'POST',
        headers: { ...headers, 'content-length': String(Buffer.byteLength(body)) },
        agent: false,
        lookup,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
      (res) => {
        // Redirects are never followed: a 3xx is simply a failed delivery.
        const chunks: Buffer[] = [];
        let size = 0;
        const done = () =>
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') });
        res.on('data', (chunk: Buffer) => {
          chunks.push(chunk.subarray(0, MAX_RESPONSE_BYTES - size));
          size += chunk.length;
          if (size >= MAX_RESPONSE_BYTES) {
            done();
            res.destroy();
          }
        });
        res.on('end', done);
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

/** A test replaces `send`. */
export const transport = { send: post };
