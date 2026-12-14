import type { OrganizationRole, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const withInviter = { invitedBy: { select: { id: true, name: true } } } as const;

/** Not accepted and not revoked. Expired ones are still "open" so an admin can resend them. */
const open = { acceptedAt: null, revokedAt: null } as const;

export const createInvitation = (
  data: {
    organizationId: string;
    email: string;
    role: OrganizationRole;
    tokenHash: string;
    invitedById: string;
    expiresAt: Date;
  },
  db: Db = prisma,
) => db.invitation.create({ data, include: withInviter });

export const revokeOpenForEmail = (
  organizationId: string,
  email: string,
  now: Date,
  db: Db = prisma,
) =>
  db.invitation.updateMany({
    where: { organizationId, email, ...open },
    data: { revokedAt: now },
  });

export async function listOpen(organizationId: string, paging: { skip: number; take: number }) {
  const where = { organizationId, ...open };
  const [rows, total] = await Promise.all([
    prisma.invitation.findMany({
      where,
      include: withInviter,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...paging,
    }),
    prisma.invitation.count({ where }),
  ]);
  return { rows, total };
}

/** Invitations that can still be accepted. */
export const countOpenInvitations = (organizationId: string, now: Date) =>
  prisma.invitation.count({ where: { organizationId, ...open, expiresAt: { gt: now } } });

export const findOpenInOrg = (organizationId: string, id: string, db: Db = prisma) =>
  db.invitation.findFirst({ where: { id, organizationId, ...open }, include: withInviter });

export const findByHash = (tokenHash: string, db: Db = prisma) =>
  db.invitation.findUnique({
    where: { tokenHash },
    include: { organization: true, ...withInviter },
  });

export const revoke = async (organizationId: string, id: string, now: Date, db: Db = prisma) =>
  (
    await db.invitation.updateMany({
      where: { id, organizationId, ...open },
      data: { revokedAt: now },
    })
  ).count;

export const replaceToken = async (
  organizationId: string,
  id: string,
  data: { tokenHash: string; expiresAt: Date },
  db: Db = prisma,
) => (await db.invitation.updateMany({ where: { id, organizationId, ...open }, data })).count;

/** Returns 1 only for the single caller that wins the race to use the invitation. */
export const consume = async (id: string, acceptedById: string, now: Date, db: Db = prisma) =>
  (
    await db.invitation.updateMany({
      where: { id, ...open, expiresAt: { gt: now } },
      data: { acceptedAt: now, acceptedById },
    })
  ).count;
