import type { Invitation } from '@prisma/client';
import type {
  InvitationDto,
  InvitationListQuery,
  InvitationPreviewDto,
  InviteMemberInput,
} from '@work/shared';
import { assignableRoles, canManageRole } from '@work/shared';
import type { User } from '@prisma/client';
import { generateToken, hashToken } from '../../lib/crypto';
import { AppError, isUniqueViolation } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { pageOf, skipTake } from '../../lib/pagination';
import { prisma } from '../../lib/prisma';
import { enqueueEmail, type EmailJob } from '../../jobs/queues';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import { assertCanAddMember } from '../billing/billing.limits';
import { findMemberByEmail } from '../members/members.repository';
import { createMember } from '../organizations/organizations.repository';
import { toSummaryDto } from '../organizations/organizations.service';
import { invitationEmail } from './invitations.emails';
import * as repo from './invitations.repository';

const DAY_MS = 24 * 60 * 60 * 1000;
export const INVITATION_TTL_MS = 7 * DAY_MS;

const invalidLink = () =>
  new AppError(400, 'INVALID_TOKEN', 'This invitation is invalid or has expired');
const notFound = () => new AppError(404, 'INVITATION_NOT_FOUND', 'Invitation not found');

type InvitationRow = Invitation & { invitedBy: { id: string; name: string } | null };

export const toInvitationDto = (row: InvitationRow, now = new Date()): InvitationDto => ({
  id: row.id,
  email: row.email,
  role: row.role,
  status: row.expiresAt > now ? 'pending' : 'expired',
  invitedBy: row.invitedBy,
  expiresAt: row.expiresAt.toISOString(),
  createdAt: row.createdAt.toISOString(),
});

/** A queue outage must not fail the request: an admin can always resend. */
async function sendEmail(job: EmailJob) {
  try {
    await enqueueEmail(job);
  } catch (err) {
    logger.error({ err, subject: job.subject }, 'Could not queue email');
  }
}

export async function invite(ctx: OrgContext, input: InviteMemberInput): Promise<InvitationDto> {
  const { organization, membership, user } = ctx;
  if (!assignableRoles(membership.role).includes(input.role)) {
    throw new AppError(403, 'ROLE_NOT_ASSIGNABLE', 'You cannot invite someone with that role');
  }
  if (await findMemberByEmail(organization.id, input.email)) {
    throw new AppError(409, 'ALREADY_MEMBER', 'That person is already in this workspace', {
      email: ['That person is already in this workspace'],
    });
  }

  const token = generateToken();
  const now = new Date();
  const created = await prisma.$transaction(async (tx) => {
    await assertCanAddMember(tx, organization.id, { replacingEmail: input.email });
    // One open invitation per address: a new one replaces the old link.
    await repo.revokeOpenForEmail(organization.id, input.email, now, tx);
    const row = await repo.createInvitation(
      {
        organizationId: organization.id,
        email: input.email,
        role: input.role,
        tokenHash: hashToken(token),
        invitedById: user.id,
        expiresAt: new Date(now.getTime() + INVITATION_TTL_MS),
      },
      tx,
    );
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'member.invited',
      resourceType: 'invitation',
      resourceId: row.id,
      metadata: { email: input.email, role: input.role },
    });
    return row;
  });

  await sendEmail(
    invitationEmail({
      to: created.email,
      inviterName: user.name,
      organizationName: organization.name,
      role: created.role,
      token,
    }),
  );
  return toInvitationDto(created, now);
}

export async function list(ctx: OrgContext, query: InvitationListQuery) {
  const { rows, total } = await repo.listOpen(
    ctx.organization.id,
    skipTake(query.page, query.pageSize),
  );
  const now = new Date();
  return pageOf(
    rows.map((r) => toInvitationDto(r, now)),
    total,
    query.page,
    query.pageSize,
  );
}

export async function revoke(ctx: OrgContext, id: string) {
  const { organization, membership, user } = ctx;
  const row = await repo.findOpenInOrg(organization.id, id);
  if (!row) throw notFound();
  if (!canManageRole(membership.role, row.role)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to change this invitation');
  }
  await prisma.$transaction(async (tx) => {
    if ((await repo.revoke(organization.id, id, new Date(), tx)) !== 1) throw notFound();
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'invitation.revoked',
      resourceType: 'invitation',
      resourceId: id,
      metadata: { email: row.email, role: row.role },
    });
  });
}

/** Issues a fresh link and expiry. The old link stops working. */
export async function resend(ctx: OrgContext, id: string): Promise<InvitationDto> {
  const { organization, membership, user } = ctx;
  const row = await repo.findOpenInOrg(organization.id, id);
  if (!row) throw notFound();
  if (!canManageRole(membership.role, row.role)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to change this invitation');
  }

  const token = generateToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS);
  await prisma.$transaction(async (tx) => {
    if (
      (await repo.replaceToken(
        organization.id,
        id,
        { tokenHash: hashToken(token), expiresAt },
        tx,
      )) !== 1
    ) {
      throw notFound();
    }
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'invitation.resent',
      resourceType: 'invitation',
      resourceId: id,
      metadata: { email: row.email, role: row.role },
    });
  });

  await sendEmail(
    invitationEmail({
      to: row.email,
      inviterName: user.name,
      organizationName: organization.name,
      role: row.role,
      token,
    }),
  );
  return toInvitationDto({ ...row, expiresAt }, now);
}

/** Looks up an invitation by its emailed token. Every failure looks the same. */
async function findUsable(token: string) {
  const row = await repo.findByHash(hashToken(token));
  if (!row || row.acceptedAt || row.revokedAt || row.expiresAt <= new Date()) throw invalidLink();
  return row;
}

/** Public: lets the invitee see what they are joining before they sign in or register. */
export async function preview(token: string): Promise<InvitationPreviewDto> {
  const row = await findUsable(token);
  return {
    organizationName: row.organization.name,
    email: row.email,
    role: row.role,
    inviterName: row.invitedBy?.name ?? null,
    expiresAt: row.expiresAt.toISOString(),
  };
}

/**
 * The invitation is bound to an email address: the signed-in account must own it.
 * Signing in already required a confirmed email, so the address is proven.
 */
export async function accept(user: User, token: string) {
  const row = await findUsable(token);
  if (row.email !== user.email) {
    throw new AppError(
      403,
      'INVITATION_EMAIL_MISMATCH',
      'This invitation was sent to a different email address. Sign in with that address to accept it',
    );
  }

  try {
    return await prisma.$transaction(async (tx) => {
      if (await findMemberByEmail(row.organizationId, user.email, tx)) {
        throw new AppError(409, 'ALREADY_MEMBER', 'You are already in this workspace');
      }
      await assertCanAddMember(tx, row.organizationId, { excludeInvitationId: row.id });
      const now = new Date();
      if ((await repo.consume(row.id, user.id, now, tx)) !== 1) throw invalidLink();
      const member = await createMember(
        { organizationId: row.organizationId, userId: user.id, role: row.role },
        tx,
      );
      await audit.record(tx, {
        organizationId: row.organizationId,
        actorId: user.id,
        action: 'invitation.accepted',
        resourceType: 'invitation',
        resourceId: row.id,
        metadata: { role: row.role },
      });
      return toSummaryDto(row.organization, member);
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new AppError(409, 'ALREADY_MEMBER', 'You are already in this workspace');
    }
    throw err;
  }
}
