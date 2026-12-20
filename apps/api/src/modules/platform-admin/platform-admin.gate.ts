import type { PlatformStaff, Session, User } from '@prisma/client';
import type { Request, RequestHandler } from 'express';
import { PLATFORM_STAFF_IDLE_MINUTES, canPlatform, type PlatformPermission } from '@work/shared';
import { AppError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import * as authRepo from '../auth/auth.repository';
import { resolveSession } from '../auth/session.service';

/**
 * The gate of the whole /platform-admin area. It is its own middleware, not part of the
 * organization routes, so a mistake in a normal route cannot open it.
 *
 * Order matters, and every refusal before the staff check is the SAME 404 a made-up URL gets, so
 * nobody who is not staff can tell the area exists:
 *   1. no session, or a session of a person who is not (or no longer) staff: 404
 *   2. staff, but two-factor is not on: 403 with a clear message
 *   3. staff with two-factor, but this session was started before two-factor was on (so it was not
 *      signed in with it): 403, sign in again
 *   4. staff idle for more than 2 hours: the session is revoked and they sign in again (401)
 */

export type StaffContext = { staff: PlatformStaff; user: User; session: Session };

const notFound = () => new AppError(404, 'NOT_FOUND', 'Not found');

export const staffOf = (req: Request): StaffContext => (req as Request & { platformStaff?: StaffContext }).platformStaff!;

export const requirePlatformStaff: RequestHandler = async (req, _res, next) => {
  const auth = await resolveSession(req);
  if (!auth) throw notFound();
  const staff = await prisma.platformStaff.findUnique({ where: { userId: auth.user.id } });
  if (!staff || staff.disabledAt) throw notFound();

  const secret = await prisma.twoFactorSecret.findUnique({
    where: { userId: auth.user.id },
    select: { confirmedAt: true },
  });
  if (!secret?.confirmedAt) {
    throw new AppError(
      403,
      'PLATFORM_TWO_FACTOR_REQUIRED',
      'Platform staff must turn on two-factor sign-in before using this area',
    );
  }
  if (auth.session.createdAt.getTime() < secret.confirmedAt.getTime()) {
    throw new AppError(
      403,
      'PLATFORM_TWO_FACTOR_SIGN_IN',
      'Sign out and sign in again with your two-factor code to use this area',
    );
  }

  // `resolveSession` returns the session as it was read, before it refreshed `lastSeenAt`, so this
  // is the idle time up to this request. Any use of the product counts as activity.
  const idleMs = Date.now() - auth.session.lastSeenAt.getTime();
  if (idleMs > PLATFORM_STAFF_IDLE_MINUTES * 60_000) {
    await authRepo.revokeSession(auth.session.id, new Date());
    throw new AppError(401, 'STAFF_SESSION_EXPIRED', 'Your staff session expired. Sign in again');
  }

  req.auth = auth;
  (req as Request & { platformStaff?: StaffContext }).platformStaff = { staff, user: auth.user, session: auth.session };
  next();
};

export const requirePlatformPermission =
  (permission: PlatformPermission): RequestHandler =>
  (req, _res, next) => {
    if (!canPlatform(staffOf(req).staff.role, permission)) {
      return next(new AppError(403, 'FORBIDDEN', 'Your staff role cannot do this'));
    }
    next();
  };
