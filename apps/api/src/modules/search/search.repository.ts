import type { Prisma } from '@prisma/client';
import type { TextMatch } from '@work/shared';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';

/**
 * Database access for global search. Every query here is a Prisma where clause built from words
 * that searchTerms() already reduced to letters and digits; no SQL text is ever assembled.
 *
 * Text matching comes in two forms (see planTextMatch in packages/shared):
 * - full-text: Prisma's `search` filter on a FULLTEXT index (MATCH ... AGAINST in boolean mode),
 *   each word as a required prefix.
 * - like: a substring match for every word, for words too short or too common for the index.
 */

// ---------- Text matching ----------

const useIndex = (m: TextMatch): m is Extract<TextMatch, { mode: 'fulltext' }> =>
  env.DATABASE_FULLTEXT && m.mode === 'fulltext';

export const titleMatch = (m: TextMatch): Prisma.IssueWhereInput =>
  useIndex(m)
    ? { title: { search: m.boolean } }
    : { AND: m.terms.map((t) => ({ title: { contains: t } })) };

export const descriptionMatch = (m: TextMatch): Prisma.IssueWhereInput =>
  useIndex(m)
    ? { description: { search: m.boolean } }
    : { AND: m.terms.map((t) => ({ description: { contains: t } })) };

export const commentMatch = (m: TextMatch): Prisma.CommentWhereInput =>
  useIndex(m)
    ? { bodyText: { search: m.boolean } }
    : { AND: m.terms.map((t) => ({ bodyText: { contains: t } })) };

// ---------- Issues ----------

const issueSelect = {
  id: true,
  number: true,
  title: true,
  description: true,
  priority: true,
  updatedAt: true,
  project: { select: { id: true, key: true, name: true } },
  status: { select: { name: true, category: true } },
  assignee: { select: { id: true, user: { select: { name: true } } } },
} satisfies Prisma.IssueSelect;
export type IssueHitRow = Prisma.IssueGetPayload<{ select: typeof issueSelect }>;

export const idsOfIssues = (where: Prisma.IssueWhereInput, take: number) =>
  prisma.issue
    .findMany({ where, select: { id: true }, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], take })
    .then((rows) => rows.map((r) => r.id));

export const countIssues = (where: Prisma.IssueWhereInput) => prisma.issue.count({ where });

export const findIssues = (where: Prisma.IssueWhereInput, skip: number, take: number) =>
  prisma.issue.findMany({
    where,
    select: issueSelect,
    orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    skip,
    take,
  });

export const findIssuesByIds = (organizationId: string, ids: string[]) =>
  ids.length === 0
    ? Promise.resolve([] as IssueHitRow[])
    : prisma.issue.findMany({ where: { organizationId, id: { in: ids } }, select: issueSelect });

// ---------- Comments ----------

const commentSelect = {
  id: true,
  bodyText: true,
  createdAt: true,
  author: { select: { id: true, user: { select: { name: true } } } },
  issue: { select: { id: true, number: true, title: true, project: { select: { key: true } } } },
} satisfies Prisma.CommentSelect;
export type CommentHitRow = Prisma.CommentGetPayload<{ select: typeof commentSelect }>;

export const countComments = (where: Prisma.CommentWhereInput) => prisma.comment.count({ where });

export const findComments = (where: Prisma.CommentWhereInput, skip: number, take: number) =>
  prisma.comment.findMany({
    where,
    select: commentSelect,
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    skip,
    take,
  });

// ---------- Projects ----------

const projectSelect = { id: true, key: true, name: true, archivedAt: true } satisfies Prisma.ProjectSelect;
export type ProjectHitRow = Prisma.ProjectGetPayload<{ select: typeof projectSelect }>;

export const countProjects = (where: Prisma.ProjectWhereInput) => prisma.project.count({ where });

export const findProjects = (where: Prisma.ProjectWhereInput, skip: number, take: number) =>
  prisma.project.findMany({
    where,
    select: projectSelect,
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    skip,
    take,
  });

// ---------- People ----------

const personSelect = {
  id: true,
  user: { select: { name: true, email: true } },
  profile: { select: { designation: true } },
} satisfies Prisma.OrganizationMemberSelect;
export type PersonHitRow = Prisma.OrganizationMemberGetPayload<{ select: typeof personSelect }>;

export const countPeople = (where: Prisma.OrganizationMemberWhereInput) =>
  prisma.organizationMember.count({ where });

export const findPeople = (where: Prisma.OrganizationMemberWhereInput, skip: number, take: number) =>
  prisma.organizationMember.findMany({
    where,
    select: personSelect,
    orderBy: [{ user: { name: 'asc' } }, { id: 'asc' }],
    skip,
    take,
  });
