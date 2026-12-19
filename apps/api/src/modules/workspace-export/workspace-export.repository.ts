import type { Prisma } from '@prisma/client';
import type { DataExportStatus } from '@work/shared';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const select = {
  id: true,
  status: true,
  storageKey: true,
  sizeBytes: true,
  startedAt: true,
  finishedAt: true,
  expiresAt: true,
  error: true,
  createdAt: true,
  requestedBy: { select: { id: true, user: { select: { name: true } } } },
} satisfies Prisma.DataExportSelect;

export type ExportRow = Prisma.DataExportGetPayload<{ select: typeof select }>;

/**
 * Takes a row lock on the workspace for the rest of the transaction, so two requests for the same
 * workspace are handled one after the other: the second one sees the first one's row. The unique
 * key on `active_organization_id` is the rule that holds even without this lock.
 */
export const lockOrganization = (organizationId: string, db: Db) =>
  db.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId} FOR UPDATE`;

export const findActive = (organizationId: string, db: Db | typeof prisma = prisma) =>
  db.dataExport.findFirst({
    where: { organizationId, status: { in: ['queued', 'running'] satisfies DataExportStatus[] } },
    select: { id: true },
  });

/** Requests made since `since`, of any outcome. A failed request still counts. */
export const requestTimesSince = async (
  organizationId: string,
  since: Date,
  db: Db | typeof prisma = prisma,
) =>
  (
    await db.dataExport.findMany({
      where: { organizationId, createdAt: { gt: since } },
      select: { createdAt: true },
      orderBy: { createdAt: 'asc' },
    })
  ).map((r) => r.createdAt);

export const create = (organizationId: string, requestedById: string, db: Db) =>
  db.dataExport.create({
    data: {
      organizationId,
      requestedById,
      status: 'queued',
      // The database rule: only one queued or running export per workspace.
      activeOrganizationId: organizationId,
    },
    select,
  });

export const findById = (organizationId: string, id: string, db: Db | typeof prisma = prisma) =>
  db.dataExport.findFirst({ where: { organizationId, id }, select });

export const listRecent = (organizationId: string, take: number) =>
  prisma.dataExport.findMany({
    where: { organizationId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take,
    select,
  });

export const countPrivateProjects = (organizationId: string, db: Db | typeof prisma = prisma) =>
  db.project.count({ where: { organizationId, visibility: 'private' } });
