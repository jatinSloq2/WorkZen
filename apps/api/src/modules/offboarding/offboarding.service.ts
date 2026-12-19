import type { Prisma } from '@prisma/client';
import {
  AUTOSTOP_AFTER_MINUTES,
  MAX_WORK_LOG_MINUTES,
  OFFBOARDING_LIST_LIMIT,
  OFFBOARDING_MAX_ISSUES,
  OUTBOX_REVIEW_REQUESTED,
  can,
  canManageRole,
  canOwnProject,
  elapsedMinutes,
  issueKey,
  workDateOf,
  type OffboardInput,
  type OffboardResultDto,
  type OffboardingPreviewDto,
} from '@work/shared';
import { relayOutboxEvent } from '../../jobs/outbox';
import { AppError, fieldError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as accountabilityEvents from '../accountability/accountability.events';
import * as audit from '../audit/audit.service';
import * as authRepo from '../auth/auth.repository';
import * as issuesRepo from '../issues/issues.repository';
import * as issues from '../issues/issues.service';
import * as membersRepo from '../members/members.repository';
import * as members from '../members/members.service';
import * as notify from '../notifications/notifications.events';
import * as projectsRepo from '../projects/projects.repository';
import * as reviewsRepo from '../reviews/reviews.repository';
import * as timeOffRepo from '../time-off/time-off.repository';
import * as timersRepo from '../timers/timers.repository';
import * as workLogsRepo from '../work-logs/work-logs.repository';
import * as repo from './offboarding.repository';

/**
 * Phase 13B offboarding. One careful action: `preview` shows what the person holds, `offboard`
 * hands it over and removes them in ONE transaction, and one `member.offboarded` entry sums it up
 * (the services it reuses write their own entries too).
 *
 * Nothing is deleted. The removal itself is the existing `members.remove`, run inside this
 * transaction, so there is no second way to remove a member. As everywhere in this code base,
 * removing a membership turns the foreign keys that point at it to NULL: comments, work logs,
 * blockers and reviews stay, and the screens show "Former member" for them. The person's own
 * notifications, preferences and queued emails go with the membership, so nothing more is sent.
 */

/** A seam for tests: forced to fail, it proves a failure late in the action undoes everything. */
export const hooks = {
  beforeRemoval: async (): Promise<void> => {},
};

const notFound = () => new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found');

async function loadTarget(ctx: OrgContext, memberId: string) {
  const target = await membersRepo.findMember(ctx.organization.id, memberId);
  if (!target) throw notFound(); // a stranger's id, an unknown id and an already removed member
  // Same rules as removing someone: the owner and an admin's peers are out of reach.
  if (target.userId === ctx.user.id) {
    throw new AppError(403, 'OFFBOARD_SELF', 'Use "Leave workspace" to remove yourself');
  }
  if (target.role === 'owner') {
    throw new AppError(403, 'OFFBOARD_OWNER', 'The owner cannot be offboarded. Transfer ownership first');
  }
  if (!canManageRole(ctx.membership.role, target.role)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to offboard this member');
  }
  return target;
}

const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

// ---------- Preview ----------

export async function preview(ctx: OrgContext, memberId: string): Promise<OffboardingPreviewDto> {
  const target = await loadTarget(ctx, memberId);
  const orgId = ctx.organization.id;
  const caller = { id: ctx.membership.id, role: ctx.membership.role };

  const [counts, reviewIssues, blockers, timer, requested, runs, teams, sessions, memberships] =
    await Promise.all([
      repo.openIssueCounts(orgId, target.id),
      repo.pendingReviewIssues(orgId, target.id),
      repo.openBlockersRaisedBy(orgId, target.id),
      timersRepo.findMine(orgId, target.id),
      repo.pendingTimeOffOf(orgId, target.id),
      repo.liveProjectsRunBy(orgId, target.id),
      repo.teamsOf(orgId, target.id),
      repo.activeSessionCount(target.userId),
      repo.membershipCount(target.userId),
    ]);

  // Everything is shown only for projects the caller can open; the rest is counted.
  const timerProject = timer
    ? (
        await prisma.issue.findFirst({
          where: { id: timer.issueId, organizationId: orgId },
          select: { projectId: true },
        })
      )?.projectId
    : undefined;
  const openable = await repo.openableProjectIds(orgId, caller, [
    ...new Set([
      ...counts.keys(),
      ...reviewIssues.map((i) => i.projectId),
      ...blockers.map((b) => b.issue.projectId),
      ...(timerProject ? [timerProject] : []),
    ]),
  ]);

  const projectRows = await repo.projectsByIds(orgId, [...counts.keys()]);
  const byKey = [...projectRows].sort((a, b) => a.key.localeCompare(b.key));
  let hidden = 0;
  let archived = 0;
  let total = 0;
  const shown: OffboardingPreviewDto['issues']['projects'] = [];
  for (const p of byKey) {
    const count = counts.get(p.id) ?? 0;
    total += count;
    if (p.archivedAt) archived += count;
    else if (!openable.has(p.id)) hidden += count;
    else {
      const rows = await repo.listOpenIssues(orgId, target.id, p.id, OFFBOARDING_LIST_LIMIT);
      shown.push({
        project: { id: p.id, key: p.key, name: p.name },
        count,
        issues: rows.map((r) => ({
          id: r.id,
          key: issueKey(r.project.key, r.number),
          title: r.title,
          status: r.status.name,
        })),
      });
    }
  }

  const visibleReviews = reviewIssues.filter((i) => openable.has(i.projectId));
  const visibleBlockers = blockers.filter((b) => openable.has(b.issue.projectId));

  // Pending time off this person would decide: owners and admins decide everyone's, a reporting
  // manager their reports', a team lead their team's. Approvers are worked out when a request is
  // decided, so nothing is stored that could point at a removed person.
  const decides =
    target.role === 'admin' || target.role === 'owner'
      ? ('all' as const)
      : [
          ...(await timeOffRepo.reportIds(orgId, target.id)),
          ...(target.role === 'team_lead' ? await timeOffRepo.ledMemberIds(orgId, target.id) : []),
        ];
  const toDecide = await repo.countPendingToDecide(orgId, target.id, decides);

  const blockedBy: string[] = [];
  if (runs.length > 0) {
    blockedBy.push(
      `${target.user.name} owns or manages ${runs.length} active project${runs.length === 1 ? '' : 's'}. Choose a new owner or manager for each`,
    );
  }
  const liveIssueCount = total - archived;
  if (liveIssueCount > OFFBOARDING_MAX_ISSUES) {
    blockedBy.push(
      `${target.user.name} has ${liveIssueCount} open issues. Hand some over first: at most ${OFFBOARDING_MAX_ISSUES} fit in one offboarding`,
    );
  }

  return {
    member: { id: target.id, name: target.user.name, role: target.role },
    issues: { total, projects: shown, hidden, archived },
    reviews: {
      total: reviewIssues.length,
      items: visibleReviews.map((i) => ({
        issueId: i.id,
        key: issueKey(i.project.key, i.number),
        title: i.title,
        projectId: i.projectId,
      })),
      hidden: reviewIssues.length - visibleReviews.length,
    },
    blockers: {
      total: blockers.length,
      items: visibleBlockers.map((b) => ({
        id: b.id,
        issueKey: issueKey(b.issue.project.key, b.issue.number),
        title: b.issue.title,
      })),
      hidden: blockers.length - visibleBlockers.length,
    },
    timer: timer
      ? timerProject && openable.has(timerProject)
        ? {
            issueKey: issueKey(timer.issue.project.key, timer.issue.number),
            title: timer.issue.title,
            startedAt: timer.startedAt.toISOString(),
          }
        : { issueKey: 'Private project', title: '', startedAt: timer.startedAt.toISOString() }
      : null,
    timeOff: { requested: requested.length, toDecide },
    projects: runs.map((p) => ({
      id: p.id,
      key: p.key,
      name: p.name,
      roles: [
        ...(p.ownerId === target.id ? (['owner'] as const) : []),
        ...(p.managerId === target.id ? (['manager'] as const) : []),
      ],
    })),
    teams: teams.map((t) => ({ id: t.team.id, name: t.team.name, lead: t.role === 'lead' })),
    sessions: { active: sessions, otherWorkspaces: Math.max(0, memberships - 1) },
    blockedBy,
  };
}

// ---------- Execute ----------

type Person = NonNullable<Awaited<ReturnType<typeof membersRepo.findMember>>>;

export async function offboard(
  ctx: OrgContext,
  memberId: string,
  input: OffboardInput,
): Promise<OffboardResultDto> {
  const target = await loadTarget(ctx, memberId);
  const orgId = ctx.organization.id;
  const name = target.user.name;

  // ----- Everything that can be refused is checked before anything is written. -----

  // Projects they run: each needs a new owner or manager (the Phase 4 rule).
  const runs = await repo.liveProjectsRunBy(orgId, target.id);
  const handovers = new Map(input.projects.map((p) => [p.projectId, p.newRunnerId]));
  if (input.projects.some((p) => !runs.some((r) => r.id === p.projectId))) {
    throw fieldError(422, 'VALIDATION_FAILED', 'projects', `Choose a new runner only for projects ${name} runs`);
  }
  const unhanded = runs.filter((r) => !handovers.has(r.id));
  if (unhanded.length > 0) {
    throw new AppError(
      409,
      'MEMBER_RUNS_PROJECTS',
      `${name} owns or manages ${unhanded.length} active project${unhanded.length === 1 ? '' : 's'}. Choose a new owner or manager for: ${unhanded.map((p) => p.key).join(', ')}`,
    );
  }
  for (const runnerId of new Set(handovers.values())) {
    const runner = await membersRepo.findMember(orgId, runnerId);
    if (!runner || runner.id === target.id || !canOwnProject(runner.role)) {
      throw fieldError(
        422,
        'PROJECT_RUNNER_NOT_ELIGIBLE',
        'projects',
        'A project can only go to another member who can run projects',
      );
    }
  }
  const runnerAfter = (p: { id: string; ownerId: string | null; managerId: string | null }) => ({
    owner: p.ownerId === target.id ? (handovers.get(p.id) ?? null) : p.ownerId,
    manager: p.managerId === target.id ? (handovers.get(p.id) ?? null) : p.managerId,
  });

  // Open issues: one choice per project, or one for all. The person must see the project.
  const counts = await repo.openIssueCounts(orgId, target.id);
  const projects = await repo.projectsByIds(orgId, [...counts.keys()]);
  const live = projects.filter((p) => !p.archivedAt); // an archived project's issues cannot be assigned
  const liveTotal = live.reduce((n, p) => n + (counts.get(p.id) ?? 0), 0);
  if (liveTotal > OFFBOARDING_MAX_ISSUES) {
    throw new AppError(
      409,
      'TOO_MANY_ISSUES',
      `${name} has ${liveTotal} open issues. Hand some over first: at most ${OFFBOARDING_MAX_ISSUES} fit in one offboarding`,
    );
  }
  const perProject = new Map(input.issues.perProject.map((p) => [p.projectId, p.assigneeId]));
  const assignee = new Map<string, Person | null>(); // project id -> new assignee
  const resolved = new Map<string, Person>();
  for (const p of live) {
    const choice = perProject.has(p.id) ? (perProject.get(p.id) ?? null) : input.issues.default;
    if (choice === undefined) {
      throw fieldError(
        422,
        'CHOICE_REQUIRED',
        'issues',
        `Choose who takes over the open issues in ${p.key}, or leave them unassigned`,
      );
    }
    if (choice === null) {
      assignee.set(p.id, null);
      continue;
    }
    if (choice === target.id) {
      throw fieldError(422, 'VALIDATION_FAILED', 'issues', `Choose someone other than ${name}`);
    }
    // The same checks a normal assignment makes: who may assign, and whether they can work here.
    const person = (await issues.resolveAssignee(ctx, p, choice, null)) as Person;
    resolved.set(choice, person);
    assignee.set(p.id, person);
  }

  // Pending review requests: a chosen person, or the manager of each issue's project.
  const pendingReviews = await repo.pendingReviewIssues(orgId, target.id);
  const reviewer = new Map<string, string>(); // issue id -> new reviewer
  if (pendingReviews.length > 0) {
    if (!input.reviews) {
      throw fieldError(
        422,
        'CHOICE_REQUIRED',
        'reviews',
        `Choose who takes over the ${pendingReviews.length} pending review request${pendingReviews.length === 1 ? '' : 's'}`,
      );
    }
    const reviewProjects = new Map(
      (await repo.projectsByIds(orgId, [...new Set(pendingReviews.map((i) => i.projectId))])).map((p) => [p.id, p]),
    );
    for (const issue of pendingReviews) {
      let toId: string | null;
      if (input.reviews.to === 'project_manager') {
        const project = reviewProjects.get(issue.projectId);
        const after = project ? runnerAfter(project) : null;
        toId = after?.manager ?? after?.owner ?? null;
        if (!toId) {
          throw fieldError(422, 'REVIEWER_INVALID', 'reviews', `${issue.project.key} has no manager to take the review. Choose a person`);
        }
      } else {
        toId = input.reviews.to;
      }
      const person = await membersRepo.findMember(orgId, toId);
      if (
        !person ||
        person.id === target.id ||
        !can(person.role, 'work.approve') ||
        !(await issues.seesProject(orgId, issue.projectId, person))
      ) {
        throw fieldError(
          422,
          'REVIEWER_INVALID',
          'reviews',
          `${person?.user.name ?? 'This person'} cannot review work in ${issue.project.key}`,
        );
      }
      reviewer.set(issue.id, person.id);
    }
  }

  // ----- One transaction: hand over, then remove through the existing path. -----

  const assignEvents: string[] = [];
  const reviewEvents: string[] = [];
  const result: OffboardResultDto['counts'] = {
    issuesReassigned: 0,
    issuesUnassigned: 0,
    reviewsReassigned: 0,
    projectsHandedOver: 0,
    timerStopped: false,
    timeOffCancelled: 0,
    teamsLeft: 0,
    sessionsRevoked: 0,
  };

  await prisma.$transaction(
    async (tx) => {
      // 1. Projects. Without this the removal below refuses (MEMBER_RUNS_PROJECTS).
      for (const p of runs) {
        const to = handovers.get(p.id);
        if (!to) throw changed();
        const data: Prisma.ProjectUncheckedUpdateInput = {};
        const fields: string[] = [];
        if (p.ownerId === target.id) {
          data.ownerId = to;
          fields.push('owner');
        }
        if (p.managerId === target.id) {
          data.managerId = to;
          fields.push('manager');
        }
        await projectsRepo.updateProject(p.id, data, tx);
        await audit.record(tx, {
          organizationId: orgId,
          actorId: ctx.user.id,
          action: 'project.updated',
          resourceType: 'project',
          resourceId: p.id,
          metadata: { key: p.key, name: p.name, fields, offboarding: true },
        });
        result.projectsHandedOver += 1;
      }

      // 2. Open issues, written exactly as a normal assignment is. The status never changes.
      for (const p of live) {
        if (!assignee.has(p.id)) throw changed();
        const next = assignee.get(p.id) ?? null;
        const rows = await repo.listOpenIssues(orgId, target.id, p.id, OFFBOARDING_MAX_ISSUES + 1, tx);
        for (const row of rows) {
          assignEvents.push(...(await issues.writeAssignment(ctx, tx, row, next)));
          if (next) result.issuesReassigned += 1;
          else result.issuesUnassigned += 1;
        }
      }
      if ((await repo.openIssueCounts(orgId, target.id, tx)).size > archivedOnly(projects, counts)) throw changed();

      // 3. Pending review requests: a new request to the new reviewer records who asked.
      for (const issue of await repo.pendingReviewIssues(orgId, target.id, tx)) {
        const toId = reviewer.get(issue.id);
        if (!toId) throw changed();
        const entry = await reviewsRepo.createEntry(
          {
            organizationId: orgId,
            issueId: issue.id,
            decision: 'requested',
            requestedById: ctx.user.id,
            reviewerId: toId,
            comment: `Passed on because ${name} left the workspace`,
          },
          tx,
        );
        if (issue.reviewerId === target.id) await issuesRepo.updateIssue(issue.id, { reviewerId: toId }, tx);
        await audit.record(tx, {
          organizationId: orgId,
          actorId: ctx.user.id,
          action: 'review.requested',
          resourceType: 'issue',
          resourceId: issue.id,
          metadata: {
            key: issueKey(issue.project.key, issue.number),
            title: issue.title,
            reviewId: entry.id,
            reviewerId: toId,
            passedOnFrom: target.id,
          },
        });
        reviewEvents.push(
          await accountabilityEvents.emit(tx, orgId, {
            type: OUTBOX_REVIEW_REQUESTED,
            payload: { organizationId: orgId, issueId: issue.id, actorId: ctx.membership.id, reviewerIds: [toId] },
          }),
        );
        result.reviewsReassigned += 1;
      }

      // 4. A running timer: stop it and book the time, flagged for the owner of the log to check.
      const timer = await timersRepo.findMine(orgId, target.id, tx);
      if (timer && (await timersRepo.remove(timer.id, target.id, tx)) === 1) {
        const elapsed = elapsedMinutes(timer.startedAt, new Date());
        const over = elapsed > AUTOSTOP_AFTER_MINUTES;
        const minutes = Math.min(Math.max(elapsed, 1), over ? AUTOSTOP_AFTER_MINUTES : MAX_WORK_LOG_MINUTES);
        const log = await workLogsRepo.createLog(
          {
            organizationId: orgId,
            issueId: timer.issueId,
            memberId: target.id,
            workDate: new Date(`${workDateOf(timer.startedAt, ctx.organization.timezone)}T00:00:00.000Z`),
            minutes,
            note: 'Stopped when the member was offboarded',
            source: 'timer',
            needsReview: true,
          },
          tx,
        );
        await audit.record(tx, {
          organizationId: orgId,
          actorId: ctx.user.id,
          action: 'timer.autostopped',
          resourceType: 'work_log',
          resourceId: log.id,
          metadata: { memberId: target.id, issueId: timer.issueId, minutes, offboarding: true },
        });
        result.timerStopped = true;
      }

      // 5. Time off they asked for and nobody has decided: cancelled. (What they would decide
      //    needs nothing: approvers are worked out when a request is decided.)
      for (const entry of await repo.pendingTimeOffOf(orgId, target.id, tx)) {
        await timeOffRepo.deleteEntry(entry.id, tx);
        await audit.record(tx, {
          organizationId: orgId,
          actorId: ctx.user.id,
          action: 'time_off.cancelled',
          resourceType: 'time_off',
          resourceId: entry.id,
          metadata: {
            member: name,
            start: dateOnly(entry.startDate),
            end: dateOnly(entry.endDate),
            status: 'pending',
            byOffboarding: true,
          },
        });
        result.timeOffCancelled += 1;
      }

      // 6. Teams: the lead role and the membership end with the membership below.
      for (const t of await repo.teamsOf(orgId, target.id, tx)) {
        await audit.record(tx, {
          organizationId: orgId,
          actorId: ctx.user.id,
          action: 'team.member_removed',
          resourceType: 'team',
          resourceId: t.team.id,
          metadata: { name: t.team.name, member: name, role: t.role, offboarding: true },
        });
        result.teamsLeft += 1;
      }

      await hooks.beforeRemoval();

      // 7. The existing removal path: refuses while they still run a project, removes the
      //    membership and writes `member.removed`. Their notifications go with it.
      await members.remove(ctx, target.id, tx);

      // 8. Sessions belong to the person, not to one workspace. They are revoked only when this
      //    was their last workspace; otherwise they keep working in the others, and the removed
      //    membership already shuts them out of this one.
      if ((await repo.membershipCount(target.userId, tx)) === 0) {
        const revoked = await authRepo.revokeUserSessions(target.userId, new Date(), undefined, tx);
        result.sessionsRevoked = revoked.count;
      }

      await audit.record(tx, {
        organizationId: orgId,
        actorId: ctx.user.id,
        action: 'member.offboarded',
        resourceType: 'member',
        resourceId: target.id,
        metadata: { userId: target.userId, name, role: target.role, ...result },
      });
    },
    { maxWait: 10_000, timeout: 60_000 },
  );

  // After the commit: hand the events to the queue, like every other writer.
  await notify.relayEvents(assignEvents);
  for (const id of reviewEvents) await relayOutboxEvent(id);
  return { memberId: target.id, name, counts: result };
}

const changed = () =>
  new AppError(409, 'CONFLICT', 'This person changed while you were offboarding them. Review the preview and try again');

/** How many of the person's projects with open issues are archived (their issues are left alone). */
function archivedOnly(
  projects: { id: string; archivedAt: Date | null }[],
  counts: Map<string, number>,
): number {
  return projects.filter((p) => p.archivedAt && counts.has(p.id)).length;
}
