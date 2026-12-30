import { timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

/**
 * Behind the web app's proxy every request arrives from the proxy's address, so limits counted per
 * address would be shared by everyone. The proxy sends the visitor's address with a secret only it
 * and the API know. Without the right secret the header is ignored, so nobody can choose their own.
 */
export function clientIp(secret: string | undefined): RequestHandler {
  const expected = secret ? Buffer.from(secret) : null;
  return (req, _res, next) => {
    const given = Buffer.from(req.get('x-proxy-secret') ?? '');
    const ip = req.get('x-client-ip');
    if (expected && ip && given.length === expected.length && timingSafeEqual(given, expected)) {
      Object.defineProperty(req, 'ip', { value: ip.slice(0, 45), configurable: true });
    }
    // Never logged or passed further.
    delete req.headers['x-proxy-secret'];
    next();
  };
}
