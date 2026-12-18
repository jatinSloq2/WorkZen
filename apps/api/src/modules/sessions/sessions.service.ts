import type { Response } from 'express';
import type { Session } from '@prisma/client';
import type { SessionDto } from '@work/shared';
import { AppError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { describeUserAgent } from '../../lib/user-agent';
import { recordSecurityEvent } from '../audit/security-events';
import * as authRepo from '../auth/auth.repository';
import { clearSessionCookie } from '../auth/session.service';
import * as repo from './sessions.repository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Never includes the token hash. */
export const toSessionDto = (s: Session, currentSessionId: string | null): SessionDto => ({
  id: s.id,
  device: describeUserAgent(s.userAgent),
  ipAddress: s.ipAddress,
  createdAt: s.createdAt.toISOString(),
  lastSeenAt: s.lastSeenAt.toISOString(),
  current: s.id === currentSessionId,
});

export async function list(userId: string, currentSessionId: string): Promise<SessionDto[]> {
  const rows = await repo.listActive(userId, new Date());
  return rows.map((s) => toSessionDto(s, currentSessionId));
}

/** Revokes one of the caller's own sessions. Signing out the current one also clears the cookie. */
export async function revokeOne(
  userId: string,
  currentSessionId: string,
  sessionId: string,
  res: Response,
): Promise<void> {
  const notFound = () => new AppError(404, 'SESSION_NOT_FOUND', 'That session was not found');
  if (!UUID.test(sessionId)) throw notFound();
  const now = new Date();
  const session = await repo.findOwnActive(userId, sessionId, now);
  if (!session) throw notFound();

  await prisma.$transaction(async (tx) => {
    await authRepo.revokeSession(session.id, now, tx);
    await recordSecurityEvent(tx, userId, 'security.session_revoked', {
      device: describeUserAgent(session.userAgent),
    });
  });
  if (session.id === currentSessionId) clearSessionCookie(res);
}

/** "Sign out everywhere else": every session but this one. Returns how many were ended. */
export async function revokeOthers(userId: string, currentSessionId: string): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const { count } = await authRepo.revokeUserSessions(userId, new Date(), currentSessionId, tx);
    if (count > 0) await recordSecurityEvent(tx, userId, 'security.sessions_revoked', { count });
    return count;
  });
}
