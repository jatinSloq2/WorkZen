import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

/** The statuses of a draft that can still be changed. The next job adds its own statuses after these. */
export const OPEN_STATUSES = ['uploaded', 'mapped', 'previewed'];

/** Every query takes the organization AND the project, so an id from another tenant or project matches nothing. */
export const findJob = (organizationId: string, projectId: string, id: string, db: Db = prisma) =>
  db.importJob.findFirst({ where: { id, organizationId, projectId } });

export type JobRow = NonNullable<Awaited<ReturnType<typeof findJob>>>;

export const countOpenDrafts = (organizationId: string, memberId: string, db: Db = prisma) =>
  db.importJob.count({
    where: { organizationId, createdById: memberId, status: { in: OPEN_STATUSES }, expiresAt: { gt: new Date() } },
  });

export const createJob = (data: Prisma.ImportJobUncheckedCreateInput, db: Db = prisma) =>
  db.importJob.create({ data });

/**
 * Saves a mapping. Only while the draft is still open and not past its expiry; raises the revision
 * and throws away the last check, which belonged to the old mapping. Returns 1 when it applied.
 */
export const saveMapping = async (
  organizationId: string,
  id: string,
  mapping: Prisma.InputJsonValue,
  options: Prisma.InputJsonValue,
  db: Db = prisma,
) =>
  (
    await db.importJob.updateMany({
      where: { id, organizationId, status: { in: OPEN_STATUSES }, expiresAt: { gt: new Date() } },
      data: {
        mapping,
        options,
        status: 'mapped',
        revision: { increment: 1 },
        previewSummary: Prisma.DbNull,
        previewProblems: Prisma.DbNull,
        previewedAt: null,
      },
    })
  ).count;

/**
 * Stores the result of a check, only if the mapping has not changed since the check began
 * (`revision`). Two checks at once write the same result; a check that lost to a new mapping
 * writes nothing. Returns 1 when it applied.
 */
export const savePreview = async (
  organizationId: string,
  id: string,
  revision: number,
  summary: Prisma.InputJsonValue,
  problems: Prisma.InputJsonValue,
  db: Db = prisma,
) =>
  (
    await db.importJob.updateMany({
      where: {
        id,
        organizationId,
        revision,
        status: { in: OPEN_STATUSES },
        expiresAt: { gt: new Date() },
      },
      data: {
        previewSummary: summary,
        previewProblems: problems,
        previewedAt: new Date(),
        status: 'previewed',
      },
    })
  ).count;

export const deleteJob = (organizationId: string, id: string, db: Db = prisma) =>
  db.importJob.deleteMany({ where: { id, organizationId, status: { in: [...OPEN_STATUSES, 'expired'] } } });

// ---------- Purge ----------

export const dueForExpiry = (now: Date, take: number) =>
  prisma.importJob.findMany({
    where: { status: { in: OPEN_STATUSES }, expiresAt: { lte: now } },
    select: { id: true, organizationId: true, storageKey: true },
    orderBy: { expiresAt: 'asc' },
    take,
  });

/** Marks one draft expired, only if it is still an open draft past its time. */
export const markExpired = async (id: string, now: Date) =>
  (
    await prisma.importJob.updateMany({
      where: { id, status: { in: OPEN_STATUSES }, expiresAt: { lte: now } },
      data: {
        status: 'expired',
        storageKey: null,
        sampleRows: [],
        fileProblems: [],
        previewSummary: Prisma.DbNull,
        previewProblems: Prisma.DbNull,
      },
    })
  ).count;

export const deleteOldExpired = (before: Date) =>
  prisma.importJob.deleteMany({ where: { status: 'expired', updatedAt: { lt: before } } });
