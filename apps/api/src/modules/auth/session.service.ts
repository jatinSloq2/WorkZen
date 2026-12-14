import type { Request, Response } from 'express';
import { env } from '../../config/env';
import { generateToken, hashToken } from '../../lib/crypto';
import * as repo from './auth.repository';

const DAY_MS = 24 * 60 * 60 * 1000;
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export async function startSession(userId: string, req: Request, res: Response) {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_DAYS * DAY_MS);
  const session = await repo.createSession({
    userId,
    tokenHash: hashToken(token),
    expiresAt,
    userAgent: req.get('user-agent')?.slice(0, 255),
    ipAddress: req.ip?.slice(0, 45),
  });
  res.cookie(env.SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    path: '/',
    expires: expiresAt,
  });
  return session;
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(env.SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    path: '/',
  });
}

/** Returns the live session and its user, or null if the cookie is missing, unknown, revoked or expired. */
export async function resolveSession(req: Request) {
  const token = req.cookies?.[env.SESSION_COOKIE_NAME];
  if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;

  const session = await repo.findSessionByHash(hashToken(token));
  const now = new Date();
  if (!session || session.revokedAt || session.expiresAt <= now) return null;

  if (now.getTime() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await repo.touchSession(session.id, now);
  }
  const { user, ...rest } = session;
  return { user, session: rest };
}
