import type { Prisma } from '@prisma/client';
import {
  TIMELINE_KINDS,
  issueKey,
  type TimelineChangeDto,
  type TimelineEntryDto,
  type TimelineKind,
  type TimelineQuery,
} from '@work/shared';
import { prisma } from '../../lib/prisma';
import { pageOf, skipTake } from '../../lib/pagination';
import type { OrgContext } from '../../middleware/organization';
import * as blockersRepo from '../blockers/blockers.repository';
import * as commentsRepo from '../comments/comments.repository';
import * as comments from '../comments/comments.service';
import type { IssueRow } from '../issues/issues.repository';
import * as issues from '../issues/issues.service';
import * as reactionsRepo from '../reactions/reactions.repository';

/**
 * The issue timeline is a merge of sources, each already sorted. A source returns its newest
 * `take` entries and how many it has in all, so the merged page is exact however the sources
 * interleave. Status changes come from `issue_status_history` (who, when, reason); the
 * `issue.transitioned` audit rows are left out here so a change is never listed twice.
 *
 * Review requests and decisions come from `reviews`, and blockers (raised, resolved) from
 * `blockers`: the rows themselves hold who, when and the text, and the audit log only repeats
 * them. So `review.*` and `blocker.*` audit actions are never read by `activitySource`
 * (`LEFT_OUT_OF_ACTIVITY`), and each fact appears exactly once.
 */
export type TimelineSource = {
  kinds: readonly TimelineKind[];
  fetch: (
    ctx: OrgContext,
    issue: IssueRow,
    q: { order: 'asc' | 'desc'; take: number; kinds: readonly TimelineKind[] },
  ) => Promise<{ entries: TimelineEntryDto[]; total: number }>;
};

const asObject = (value: unknown): Record<string, unknown> => {
  let v = value;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return {};
    }
  }
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
};
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const named = (v: unknown) => str(asObject(v).name);

/**
 * What each audit action means on a timeline. Anything not listed is left off. `issue.transitioned`
 * is deliberately absent: status changes are read from `issue_status_history` (`historySource`).
 */
const ACTIONS: Record<string, { kind: Exclude<TimelineKind, 'comment'>; describe: (m: Record<string, unknown>) => { summary: string; changes: TimelineChangeDto[] } }> = {
  'issue.created': { kind: 'activity', describe: () => ({ summary: 'created this issue', changes: [] }) },
  'issue.updated': {
    kind: 'field',
    describe: (m) => {
      const fields = Array.isArray(m.fields) ? m.fields.filter((f): f is string => typeof f === 'string') : [];
      return {
        summary: fields.length > 0 ? `changed the ${fields.join(', ')}` : 'changed this issue',
        changes: fields.map((field) => ({ field, from: null, to: null })),
      };
    },
  },
  'issue.assigned': {
    kind: 'field',
    describe: (m) => {
      const from = named(m.from);
      const to = named(m.to);
      return {
        summary: to ? `assigned this to ${to}` : 'removed the assignee',
        changes: [{ field: 'Assignee', from, to }],
      };
    },
  },
  'issue.link_added': {
    kind: 'activity',
    describe: (m) => ({
      summary: `linked this to ${str(asObject(m.other).key) ?? 'another issue'}`,
      changes: [],
    }),
  },
  'issue.link_removed': {
    kind: 'activity',
    describe: (m) => ({
      summary: `removed the link to ${str(asObject(m.other).key) ?? 'another issue'}`,
      changes: [],
    }),
  },
  'attachment.added': {
    kind: 'activity',
    describe: (m) => ({ summary: `attached ${str(m.filename) ?? 'a file'}`, changes: [] }),
  },
  'attachment.deleted': {
    kind: 'activity',
    describe: (m) => ({ summary: `removed the attachment ${str(m.filename) ?? 'a file'}`, changes: [] }),
  },
  'issue.cloned': { kind: 'activity', describe: () => ({ summary: 'cloned this issue', changes: [] }) },
  'issue.moved': {
    kind: 'activity',
    describe: (m) => ({
      summary: str(m.project) ? `moved this issue to ${str(m.project)}` : 'moved this issue to another project',
      changes: [],
    }),
  },
  'issue.merged': {
    kind: 'activity',
    describe: (m) => ({
      summary: `merged this issue into ${str(asObject(m.into).key) ?? 'another issue'}`,
      changes: [],
    }),
  },
  'issue.restored': { kind: 'activity', describe: () => ({ summary: 'restored this issue from the trash', changes: [] }) },
};

/**
 * Audit actions that are told by another source and must never also come from the audit log.
 * `ACTIONS` above is a whitelist, so these are absent from it already; this list states the rule
 * and `activitySource` filters by it again, so adding one of them to `ACTIONS` by mistake does
 * not make it appear twice. A test holds the two apart.
 */
export const LEFT_OUT_OF_ACTIVITY: readonly string[] = [
  'issue.transitioned', // `historySource`
  'review.requested', // `reviewSource`
  'review.approved',
  'review.changes_requested',
  'blocker.raised', // `blockerSource`
  'blocker.resolved',
];

const commentSource: TimelineSource = {
  kinds: ['comment'],
  async fetch(ctx, issue, { order, take, kinds }) {
    if (!kinds.includes('comment')) return { entries: [], total: 0 };
    const { rows, total } = await commentsRepo.listLive(ctx.organization.id, issue.id, order, take);
    const reactions = reactionsRepo.summarize(
      await reactionsRepo.forTargets(ctx.organization.id, rows.map((r) => r.id)),
      ctx.membership.id,
    );
    return {
      total,
      entries: rows.map((r) => ({
        id: `comment:${r.id}`,
        kind: 'comment' as const,
        at: r.createdAt.toISOString(),
        actor: r.author ? { id: r.author.id, name: r.author.user.name } : null,
        comment: comments.toDto(ctx, issue, r, [], reactions),
        summary: null,
        reason: null,
        changes: [],
      })),
    };
  },
};

/**
 * Status changes, from the history table that every transition writes in its own transaction.
 * A row with no "from" is where the issue began (create, clone, the Phase 7 backfill): the
 * `issue.created` and `issue.cloned` entries already say that, so it is not a change and is left out.
 */
const historySource: TimelineSource = {
  kinds: ['status'],
  async fetch(ctx, issue, { order, take, kinds }) {
    if (!kinds.includes('status')) return { entries: [], total: 0 };
    const where: Prisma.IssueStatusHistoryWhereInput = {
      organizationId: ctx.organization.id,
      issueId: issue.id,
      fromStatusId: { not: null },
    };
    const [rows, total] = await Promise.all([
      prisma.issueStatusHistory.findMany({
        where,
        include: {
          from: { select: { name: true } },
          to: { select: { name: true } },
          actor: { select: { id: true, name: true } },
        },
        orderBy: [{ createdAt: order }, { id: order }],
        take,
      }),
      prisma.issueStatusHistory.count({ where }),
    ]);
    return {
      total,
      entries: rows.map((r) => {
        const from = r.from?.name ?? null;
        return {
          id: `status:${r.id}`,
          kind: 'status' as const,
          at: r.createdAt.toISOString(),
          actor: r.actor ? { id: r.actor.id, name: r.actor.name } : null,
          comment: null,
          summary: `moved this from ${from ?? 'a previous status'} to ${r.to.name}`,
          reason: r.reason,
          changes: [{ field: 'Status', from, to: r.to.name }],
        };
      }),
    };
  },
};

const activitySource: TimelineSource = {
  kinds: ['field', 'activity'],
  async fetch(ctx, issue, { order, take, kinds }) {
    const actions = Object.entries(ACTIONS)
      .filter(([action, a]) => kinds.includes(a.kind) && !LEFT_OUT_OF_ACTIVITY.includes(action))
      .map(([action]) => action);
    if (actions.length === 0) return { entries: [], total: 0 };
    const key = issueKey(issue.project.key, issue.number);
    const where: Prisma.ActivityLogWhereInput = {
      organizationId: ctx.organization.id,
      resourceType: 'issue',
      action: { in: actions },
      OR: [
        { resourceId: issue.id },
        // A merge is logged on the issue that went away. The survivor shows it too.
        { action: 'issue.merged', metadata: { path: '$.into.key', equals: key } },
      ],
    };
    const [rows, total] = await Promise.all([
      prisma.activityLog.findMany({
        where,
        include: { actor: { select: { id: true, name: true } } },
        orderBy: [{ createdAt: order }, { id: order }],
        take,
      }),
      prisma.activityLog.count({ where }),
    ]);
    return {
      total,
      entries: rows.map((r) => {
        const meta = asObject(r.metadata);
        const spec = ACTIONS[r.action]!;
        const described = spec.describe(meta);
        const summary =
          r.action === 'issue.merged' && r.resourceId !== issue.id
            ? `merged ${str(meta.key) ?? 'another issue'} into this issue`
            : described.summary;
        return {
          id: `activity:${r.id}`,
          kind: spec.kind,
          at: r.createdAt.toISOString(),
          actor: r.actor ? { id: r.actor.id, name: r.actor.name } : null,
          comment: null,
          summary,
          reason: null,
          changes: described.changes,
        };
      }),
    };
  },
};

const person = { select: { id: true, user: { select: { name: true } } } } as const;

/**
 * Review requests and decisions: who, when, what (requested, approved, changes requested) and the
 * comment. The reviewer's name is shown only on a request, where the row names one.
 */
const reviewSource: TimelineSource = {
  kinds: ['review'],
  async fetch(ctx, issue, { order, take, kinds }) {
    if (!kinds.includes('review')) return { entries: [], total: 0 };
    const where: Prisma.ReviewWhereInput = { organizationId: ctx.organization.id, issueId: issue.id };
    const [rows, total] = await Promise.all([
      prisma.review.findMany({
        where,
        include: {
          decidedBy: { select: { id: true, name: true } },
          requestedBy: { select: { id: true, name: true } },
          reviewer: person,
        },
        orderBy: [{ createdAt: order }, { id: order }],
        take,
      }),
      prisma.review.count({ where }),
    ]);
    return {
      total,
      entries: rows.map((r) => {
        const who = r.decision === 'requested' ? r.requestedBy : r.decidedBy;
        const summary =
          r.decision === 'approved'
            ? r.selfApproved
              ? 'approved this (their own work)'
              : 'approved this'
            : r.decision === 'changes_requested'
              ? 'asked for changes'
              : r.reviewer
                ? `asked ${r.reviewer.user.name} to review this`
                : 'asked for a review';
        return {
          id: `review:${r.id}`,
          kind: 'review' as const,
          at: r.createdAt.toISOString(),
          actor: who ? { id: who.id, name: who.name } : null,
          comment: null,
          summary,
          reason: null,
          changes: [],
          decision: r.decision,
          note: r.comment,
        };
      }),
    };
  },
};

/**
 * Blockers. One row is up to two entries: when it was raised (by whom, why) and when it was
 * resolved (by whom, with what note). The two streams are each sorted, so merging them and keeping
 * the newest `take` is exact, and `total` counts both. A blocking issue is named only if the
 * viewer may open it, as on the blockers panel.
 */
const blockerSource: TimelineSource = {
  kinds: ['blocker'],
  async fetch(ctx, issue, { order, take, kinds }) {
    if (!kinds.includes('blocker')) return { entries: [], total: 0 };
    const orgId = ctx.organization.id;
    const base = { organizationId: orgId, issueId: issue.id };
    const include = {
      raisedBy: person,
      resolvedBy: person,
      blockingIssue: { select: { id: true, number: true, title: true, project: { select: { key: true } } } },
    } satisfies Prisma.BlockerInclude;
    const [raised, resolved, raisedTotal, resolvedTotal] = await Promise.all([
      prisma.blocker.findMany({ where: base, include, orderBy: [{ raisedAt: order }, { id: order }], take }),
      prisma.blocker.findMany({
        where: { ...base, resolvedAt: { not: null } },
        include,
        orderBy: [{ resolvedAt: order }, { id: order }],
        take,
      }),
      prisma.blocker.count({ where: base }),
      prisma.blocker.count({ where: { ...base, resolvedAt: { not: null } } }),
    ]);
    const visible = await blockersRepo.visibleIssueIds(
      orgId,
      [...new Set([...raised, ...resolved].flatMap((b) => (b.blockingIssue ? [b.blockingIssue.id] : [])))],
      ctx.membership.role,
      ctx.membership.id,
    );
    const actor = (p: { id: string; user: { name: string } } | null) =>
      p ? { id: p.id, name: p.user.name } : null;
    const blockedBy = (b: (typeof raised)[number]) =>
      b.blockingIssue && visible.has(b.blockingIssue.id)
        ? {
            id: b.blockingIssue.id,
            key: issueKey(b.blockingIssue.project.key, b.blockingIssue.number),
            title: b.blockingIssue.title,
          }
        : null;
    const entries: TimelineEntryDto[] = [
      ...raised.map((b) => {
        const by = blockedBy(b);
        return {
          id: `blocker:${b.id}:raised`,
          kind: 'blocker' as const,
          at: b.raisedAt.toISOString(),
          actor: actor(b.raisedBy),
          comment: null,
          summary: by ? `raised a blocker: waiting for ${by.key}` : 'raised a blocker',
          reason: null,
          changes: [],
          decision: 'raised' as const,
          note: b.reason,
          blockedBy: by,
        };
      }),
      ...resolved.map((b) => ({
        id: `blocker:${b.id}:resolved`,
        kind: 'blocker' as const,
        at: b.resolvedAt!.toISOString(),
        actor: actor(b.resolvedBy),
        comment: null,
        summary: 'resolved a blocker',
        reason: null,
        changes: [],
        decision: 'resolved' as const,
        note: b.resolutionNote,
        blockedBy: null,
      })),
    ];
    return { entries: sortEntries(entries, order).slice(0, take), total: raisedTotal + resolvedTotal };
  },
};

/** The one ordering of the timeline: by time, then by id, in the direction asked for. */
export function sortEntries(entries: TimelineEntryDto[], order: 'asc' | 'desc'): TimelineEntryDto[] {
  const dir = order === 'asc' ? 1 : -1;
  return [...entries].sort((a, b) => (a.at < b.at ? -dir : a.at > b.at ? dir : a.id < b.id ? -dir : dir));
}

export const SOURCES: TimelineSource[] = [
  commentSource,
  historySource,
  activitySource,
  reviewSource,
  blockerSource,
];

export async function list(ctx: OrgContext, issueRef: string, query: TimelineQuery) {
  const issue = await issues.loadVisible(ctx, issueRef);
  const kinds = query.kinds && query.kinds.length > 0 ? query.kinds : TIMELINE_KINDS;
  const { skip, take } = skipTake(query.page, query.pageSize);
  const results = await Promise.all(
    SOURCES.map((s) => s.fetch(ctx, issue, { order: query.order, take: skip + take, kinds })),
  );
  const merged = sortEntries(
    results.flatMap((r) => r.entries),
    query.order,
  );
  const total = results.reduce((n, r) => n + r.total, 0);
  return pageOf(merged.slice(skip, skip + take), total, query.page, query.pageSize);
}
