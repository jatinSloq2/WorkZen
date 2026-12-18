import type { Request } from 'express';
import { env } from '../config/env';
import { resolveSession } from '../modules/auth/session.service';

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const key = part.slice(0, i).trim();
    try {
      out[key] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      /* a malformed cookie is simply not used */
    }
  }
  return out;
}

/** The person behind a connection, or null: no cookie, a revoked or expired session, a foreign origin. */
export async function authenticateSocket(
  cookieHeader: string | undefined,
  origin: string | undefined,
): Promise<{ userId: string } | null> {
  if (origin !== env.WEB_ORIGIN) return null;
  const session = await resolveSession({ cookies: parseCookies(cookieHeader) } as unknown as Request);
  return session ? { userId: session.user.id } : null;
}
