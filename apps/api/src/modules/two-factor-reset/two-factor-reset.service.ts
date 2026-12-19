import type { Prisma } from '@prisma/client';
import {
  canManageRole,
  type ActivityAction,
  type TwoFactorResetDto,
  type TwoFactorResetStateDto,
} from '@work/shared';
import { env } from '../../config/env';
import { enqueueEmail, type EmailJob } from '../../jobs/queues';
import { generateToken, hashToken } from '../../lib/crypto';
import { AppError, isUniqueViolation } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as authRepo from '../auth/auth.repository';
import * as membersRepo from '../members/members.repository';
import { resetAppliedEmail, resetRequestedEmail } from './two-factor-reset.emails';
import * as repo from './two-factor-reset.repository';

type Db = Prisma.TransactionClient;

/**
 * Phase 13B. Two-factor authentication belongs to the PERSON, across every workspace, so an
 * owner or admin of one workspace cannot simply switch it off. They start a RESET: the person is
 * emailed with a one-time "this wasn't me" link, nothing changes for `TWO_FACTOR_RESET_DELAY_HOURS`
 * (default 48), and the person or any owner or admin of a workspace they belong to can cancel
 * until then. A worker job (jobs/two-factor-resets.ts) applies due resets: the secret and recovery
 * codes go, every session is revoked, and the next sign-in is by password alone. The person is not
 * forced to enrol again (there is no such step in the sign-in code); the email and their profile
 * ask them to turn two-factor on again.
 *
 * Every step is written to the audit log of EVERY workspace the person belongs to. The workspace
 * the request came from also sees who asked; the others see only that a reset was asked for, so
 * nothing about another workspace leaks. No token or hash is ever logged or returned.
 */

const notFound = () => new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found');
const invalidToken = () =>
  new AppError(400, 'INVALID_TOKEN', 'This link is not valid or was already used');
const pendingExists = () =>
  new AppError(409, 'RESET_PENDING', 'A two-factor reset is already waiting for this person');

async function loadTarget(ctx: OrgContext, memberId: string) {
  const target = await membersRepo.findMember(ctx.organization.id, memberId);
  if (!target) throw notFound();
  if (target.userId === ctx.user.id) {
    throw new AppError(
      403,
      'RESET_SELF',
      'You cannot reset your own two-factor authentication this way. Use a recovery code or ask another admin',
    );
  }
  // An admin cannot reset another admin or the owner; the owner can reset an admin.
  if (!canManageRole(ctx.membership.role, target.role)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to reset this member');
  }
  return target;
}

export const toDto = (row: repo.ResetRow): TwoFactorResetDto => ({
  id: row.id,
  memberId: '',
  status: row.status,
  requestedBy: row.requestedBy ? { id: row.requestedBy.id, name: row.requestedBy.user.name } : null,
  requestedAt: row.createdAt.toISOString(),
  effectiveAt: row.effectiveAt.toISOString(),
});

/** A queue outage must not fail the request: the reset stays pending and can be cancelled. */
async function sendEmail(job: EmailJob) {
  try {
    await enqueueEmail(job);
  } catch (err) {
    logger.error({ err, subject: job.subject }, 'Could not queue email');
  }
}

/**
 * One entry per workspace the person belongs to, as a `member` entry about their own membership.
 * `from` is the workspace the request came from: only that one gets `detail`.
 */
async function recordForUser(
  db: Db,
  userId: string,
  actorId: string | null,
  action: ActivityAction,
  resetId: string,
  from: { organizationId: string; detail: Record<string, unknown> } | null,
) {
  for (const m of await repo.memberships(userId, db)) {
    await audit.record(db, {
      organizationId: m.organizationId,
      actorId,
      action,
      resourceType: 'member',
      resourceId: m.id,
      metadata: {
        resetId,
        ...(from && from.organizationId === m.organizationId ? from.detail : {}),
      },
    });
  }
}

// ---------- For owners and admins ----------

export async function state(ctx: OrgContext, memberId: string): Promise<TwoFactorResetStateDto> {
  const target = await loadTarget(ctx, memberId);
  const [enabled, pending] = await Promise.all([
    repo.hasConfirmedSecret(target.userId),
    repo.findPendingForUser(target.userId),
  ]);
  return {
    memberId: target.id,
    twoFactorEnabled: enabled,
    pending: pending ? { ...toDto(pending), memberId: target.id } : null,
    delayHours: env.TWO_FACTOR_RESET_DELAY_HOURS,
  };
}

export async function request(ctx: OrgContext, memberId: string): Promise<TwoFactorResetDto> {
  const target = await loadTarget(ctx, memberId);
  if (!(await repo.hasConfirmedSecret(target.userId))) {
    throw new AppError(409, 'TWO_FACTOR_NOT_ENABLED', 'This person has not turned on two-factor authentication');
  }
  if (await repo.findPendingForUser(target.userId)) throw pendingExists();

  const token = generateToken();
  const effectiveAt = new Date(Date.now() + env.TWO_FACTOR_RESET_DELAY_HOURS * 60 * 60 * 1000);
  let row: repo.ResetRow;
  try {
    row = await prisma.$transaction(async (tx) => {
      const created = await repo.create(
        {
          userId: target.userId,
          organizationId: ctx.organization.id,
          requestedById: ctx.membership.id,
          tokenHash: hashToken(token),
          effectiveAt,
          pendingUserId: target.userId, // the unique key: one pending reset per person, even in a race
        },
        tx,
      );
      await recordForUser(tx, target.userId, ctx.user.id, 'security.two_factor_reset_requested', created.id, {
        organizationId: ctx.organization.id,
        detail: { requestedBy: ctx.user.name, effectiveAt: effectiveAt.toISOString() },
      });
      return created;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw pendingExists();
    throw err;
  }

  await sendEmail(
    resetRequestedEmail({
      to: target.user.email,
      requestedBy: ctx.user.name,
      organizationName: ctx.organization.name,
      effectiveAt,
      token,
    }),
  );
  return { ...toDto(row), memberId: target.id };
}

/** An owner or admin takes the request back, for example when the person found their device. */
export async function cancel(ctx: OrgContext, memberId: string): Promise<void> {
  const target = await loadTarget(ctx, memberId);
  const pending = await repo.findPendingForUser(target.userId);
  if (!pending) throw new AppError(404, 'NO_PENDING_RESET', 'There is no waiting reset for this person');
  await prisma.$transaction(async (tx) => {
    if ((await repo.settle(pending.id, 'cancelled', new Date(), tx)) !== 1) throw pendingGone();
    await recordForUser(tx, target.userId, ctx.user.id, 'security.two_factor_reset_cancelled', pending.id, {
      organizationId: ctx.organization.id,
      detail: { cancelledBy: ctx.user.name },
    });
  });
}

const pendingGone = () =>
  new AppError(409, 'CONFLICT', 'This reset was cancelled or applied a moment ago. Reload and try again');

// ---------- For the person ----------

/** The public "this wasn't me" link. The token is the credential; a used or unknown one is a 400. */
export async function cancelWithToken(token: string): Promise<void> {
  const row = await repo.findByTokenHash(hashToken(token));
  if (!row || row.status !== 'pending') throw invalidToken();
  await prisma.$transaction(async (tx) => {
    if ((await repo.settle(row.id, 'cancelled', new Date(), tx)) !== 1) throw invalidToken();
    await recordForUser(tx, row.userId, row.userId, 'security.two_factor_reset_cancelled', row.id, {
      organizationId: row.organizationId,
      detail: { cancelledBy: 'the person, from the email link' },
    });
  });
}

/**
 * Signing in with a valid second factor proves the person still has their device, so a waiting
 * reset is cancelled. It never makes a sign-in fail.
 */
export async function cancelOnSignIn(userId: string): Promise<void> {
  try {
    const pending = await repo.findPendingForUser(userId);
    if (!pending) return;
    await prisma.$transaction(async (tx) => {
      if ((await repo.settle(pending.id, 'cancelled', new Date(), tx)) !== 1) return;
      await recordForUser(tx, userId, userId, 'security.two_factor_reset_cancelled', pending.id, {
        organizationId: pending.organizationId,
        detail: { cancelledBy: 'the person, by signing in' },
      });
    });
  } catch (err) {
    logger.warn({ err }, 'Could not cancel a waiting two-factor reset on sign-in');
  }
}

// ---------- For the worker ----------

/**
 * Applies every reset whose waiting period is over, and only those. Safe to run twice at once or
 * again: a row moves from pending to applied exactly once, and the loser does nothing.
 */
export async function applyDue(now = new Date()): Promise<{ applied: number }> {
  let applied = 0;
  for (const due of await repo.listDue(now, 100)) {
    const done = await prisma.$transaction(async (tx) => {
      if ((await repo.settle(due.id, 'applied', now, tx)) !== 1) return false;
      await repo.removeTwoFactor(due.userId, tx);
      await authRepo.revokeUserSessions(due.userId, now, undefined, tx);
      await recordForUser(tx, due.userId, null, 'security.two_factor_reset_applied', due.id, null);
      return true;
    });
    if (!done) continue;
    applied += 1;
    const user = await prisma.user.findUnique({ where: { id: due.userId }, select: { email: true } });
    if (user) await sendEmail(resetAppliedEmail({ to: user.email }));
  }
  return { applied };
}
