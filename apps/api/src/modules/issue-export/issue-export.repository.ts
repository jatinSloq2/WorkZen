import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

const person = { select: { user: { select: { name: true, email: true } } } } as const;

const include = {
  project: { select: { id: true, key: true, name: true } },
  type: { select: { name: true } },
  status: { select: { name: true } },
  assignee: person,
  reviewer: person,
  reporter: person,
  labels: { select: { label: { select: { name: true } } } },
  parent: { select: { number: true } },
} satisfies Prisma.IssueInclude;

export type ExportRow = Prisma.IssueGetPayload<{ include: typeof include }>;

export const countIssues = (where: Prisma.IssueWhereInput) => prisma.issue.count({ where });

/**
 * The next batch, oldest first, after `cursor`. The order is (created, id): `created_at` never
 * changes, so an edit made while the export runs cannot move a row across a batch boundary and
 * drop or repeat it. Keyset paging, so batch 100 is as cheap as batch 1.
 */
export function issueBatch(
  where: Prisma.IssueWhereInput,
  cursor: { createdAt: Date; id: string } | null,
  take: number,
) {
  return prisma.issue.findMany({
    where: cursor
      ? {
          AND: [
            where,
            {
              OR: [
                { createdAt: { gt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { gt: cursor.id } },
              ],
            },
          ],
        }
      : where,
    include,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take,
  });
}
