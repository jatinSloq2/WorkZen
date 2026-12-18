import type { Prisma } from '@prisma/client';
import { MAX_REVIEW_HISTORY } from '@work/shared';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const include = {
  decidedBy: { select: { id: true, name: true } },
  requestedBy: { select: { id: true, name: true } },
  reviewer: { select: { id: true, user: { select: { name: true } } } },
} satisfies Prisma.ReviewInclude;

export type ReviewRow = Prisma.ReviewGetPayload<{ include: typeof include }>;

/** Newest first. Every query carries the organization id. */
export const listForIssue = (organizationId: string, issueId: string, db: Db = prisma) =>
  db.review.findMany({
    where: { organizationId, issueId },
    include,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: MAX_REVIEW_HISTORY,
  });

export const createEntry = (data: Prisma.ReviewUncheckedCreateInput, db: Db) =>
  db.review.create({ data, select: { id: true } });

/** The project switches the review rules read. Not part of the issue row, so read here. */
export const projectSettings = (organizationId: string, projectId: string, db: Db = prisma) =>
  db.project.findFirst({
    where: { id: projectId, organizationId },
    select: { reviewRequired: true, allowSelfApproval: true },
  });
