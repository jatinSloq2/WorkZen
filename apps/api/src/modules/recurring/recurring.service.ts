import type { Prisma } from '@prisma/client';
import {
  MAX_RECURRING_RULES,
  RECURRING_RUNS_PAGE,
  can,
  currentPeriod,
  nextPeriodAfter,
  workingDaysToMask,
  type CreateRecurringRuleInput,
  type RecurringListQuery,
  type RecurringRunNowDto,
  type RecurringRunsPageDto,
  type RecurringRunsQuery,
  type UpdateRecurringRuleInput,
} from '@work/shared';
import { AppError, fieldError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as templatesRepo from '../issue-templates/issue-templates.repository';
import { belongsToProject, seesProject } from '../issues/issues.service';
import { findMember } from '../members/members.repository';
import * as projectsRepo from '../projects/projects.repository';
import { scheduleOf, statusOf, toRuleDto, toRunDto } from './recurring.mapping';
import * as repo from './recurring.repository';
import { blockedReason, runPeriod } from './recurring.run';

const notFound = () => new AppError(404, 'RECURRING_NOT_FOUND', 'Recurring task not found');
const projectNotFound = () => new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
const asDate = (v: string | null) => (v ? new Date(`${v}T00:00:00.000Z`) : null);

const isAdmin = (ctx: OrgContext) => ctx.membership.role === 'owner' || ctx.membership.role === 'admin';

/**
 * The project, if this person may manage rules in it. A project they cannot open is a plain 404,
 * and so is a public project a manager does not belong to: rules there are not theirs to see.
 */
async function reachableProject(ctx: OrgContext, projectId: string) {
  const project = await projectsRepo.findVisible(
    ctx.organization.id,
    projectId,
    projectsRepo.visibleProjects(ctx.membership.role, ctx.membership.id),
  );
  if (!project) throw projectNotFound();
  if (!isAdmin(ctx) && !(await belongsToProject(ctx, project))) throw projectNotFound();
  return project;
}

/** Which of these projects this person manages rules in. One query for the "belongs" part. */
async function reachableIds(
  ctx: OrgContext,
  projects: { id: string; ownerId: string | null; managerId: string | null }[],
) {
  if (isAdmin(ctx)) return new Set(projects.map((p) => p.id));
  const via = await projectsRepo.belongingVia(ctx.organization.id, ctx.membership.id, projects.map((p) => p.id));
  return new Set(
    projects
      .filter((p) => p.ownerId === ctx.membership.id || p.managerId === ctx.membership.id || via.has(p.id))
      .map((p) => p.id),
  );
}

async function loadReachable(ctx: OrgContext, id: string) {
  const row = await repo.findLive(ctx.organization.id, id);
  if (!row) throw notFound();
  await reachableProject(ctx, row.projectId).catch(() => {
    throw notFound();
  });
  return row;
}

async function people(organizationId: string, ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((i): i is string => !!i))];
  const rows =
    wanted.length === 0
      ? []
      : await prisma.organizationMember.findMany({
          where: { organizationId, id: { in: wanted } },
          select: { id: true, user: { select: { name: true } } },
        });
  return new Map(rows.map((r) => [r.id, { id: r.id, name: r.user.name }]));
}

async function dtos(organizationId: string, rows: repo.RuleRow[]) {
  const map = await people(organizationId, rows.flatMap((r) => [r.assigneeId, r.reviewerId]));
  return rows.map((r) =>
    toRuleDto(r, r.assigneeId ? (map.get(r.assigneeId) ?? null) : null, r.reviewerId ? (map.get(r.reviewerId) ?? null) : null),
  );
}
const dto = async (organizationId: string, row: repo.RuleRow) => (await dtos(organizationId, [row]))[0]!;

// ---------- Validation of a rule's references ----------

async function checkReferences(
  ctx: OrgContext,
  project: { id: string },
  input: { templateId: string; assigneeId: string | null; reviewerId: string | null },
) {
  const orgId = ctx.organization.id;
  const template = await templatesRepo.findLive(orgId, input.templateId);
  if (
    !template ||
    (template.scope === 'projects' && !template.projects.some((l) => l.projectId === project.id))
  ) {
    throw fieldError(422, 'TEMPLATE_NOT_FOUND', 'templateId', 'Choose a template that can be used in this project');
  }
  if (input.assigneeId) {
    const m = await findMember(orgId, input.assigneeId);
    if (!m) throw fieldError(422, 'VALIDATION_FAILED', 'assigneeId', 'Choose someone from this workspace');
    if (!can(m.role, 'issues.create')) {
      throw fieldError(422, 'ASSIGNEE_NOT_ELIGIBLE', 'assigneeId', `${m.user.name} has read-only access and cannot be assigned work`);
    }
    if (!(await seesProject(orgId, project.id, m))) {
      throw fieldError(422, 'ASSIGNEE_CANNOT_SEE_PROJECT', 'assigneeId', `${m.user.name} cannot see this private project. Add them to it first`);
    }
  }
  if (input.reviewerId) {
    const m = await findMember(orgId, input.reviewerId);
    if (!m) throw fieldError(422, 'VALIDATION_FAILED', 'reviewerId', 'Choose someone from this workspace');
    if (!can(m.role, 'work.approve')) {
      throw fieldError(422, 'REVIEWER_NOT_ELIGIBLE', 'reviewerId', `${m.user.name} has read-only access and cannot review work`);
    }
    if (!(await seesProject(orgId, project.id, m))) {
      throw fieldError(422, 'REVIEWER_CANNOT_SEE_PROJECT', 'reviewerId', `${m.user.name} cannot see this private project. Add them to it first`);
    }
  }
}

function columns(ctx: OrgContext, input: UpdateRecurringRuleInput) {
  const schedule = {
    kind: input.kind,
    weekdays: input.kind === 'weekly' ? [...new Set(input.weekdays)].sort((a, b) => a - b) : [],
    dayOfMonth: input.kind === 'monthly_day' ? input.dayOfMonth : null,
    intervalDays: input.kind === 'every_n_days' ? input.intervalDays : null,
    timeOfDay: input.timeOfDay,
    // The workspace's time zone as it is now: the period keys are dates in this zone.
    timeZone: ctx.organization.timezone,
    startDate: input.startDate,
    endDate: input.endDate,
  };
  return {
    schedule,
    data: {
      name: input.name,
      templateId: input.templateId,
      kind: schedule.kind,
      weekdays: workingDaysToMask(schedule.weekdays),
      dayOfMonth: schedule.dayOfMonth,
      intervalDays: schedule.intervalDays,
      timeOfDay: schedule.timeOfDay,
      timeZone: schedule.timeZone,
      startDate: asDate(schedule.startDate)!,
      endDate: asDate(schedule.endDate),
      assigneeId: input.assigneeId,
      reviewerId: input.reviewerId,
    },
  };
}

// ---------- Reading ----------

export async function list(ctx: OrgContext, query: RecurringListQuery) {
  if (query.projectId) await reachableProject(ctx, query.projectId);
  const rows = await repo.listLive(
    ctx.organization.id,
    query.projectId ? { projectId: query.projectId } : {},
  );
  const projects = await prisma.project.findMany({
    where: {
      AND: [
        { organizationId: ctx.organization.id, id: { in: [...new Set(rows.map((r) => r.projectId))] } },
        projectsRepo.visibleProjects(ctx.membership.role, ctx.membership.id),
      ],
    },
    select: { id: true, ownerId: true, managerId: true },
  });
  const reach = await reachableIds(ctx, projects);
  return { rules: await dtos(ctx.organization.id, rows.filter((r) => reach.has(r.projectId))) };
}

export async function get(ctx: OrgContext, id: string) {
  return { rule: await dto(ctx.organization.id, await loadReachable(ctx, id)) };
}

export async function listRuns(ctx: OrgContext, id: string, query: RecurringRunsQuery): Promise<RecurringRunsPageDto> {
  await loadReachable(ctx, id);
  const pageSize = query.pageSize ?? RECURRING_RUNS_PAGE;
  const { rows, total } = await repo.listRuns(ctx.organization.id, id, (query.page - 1) * pageSize, pageSize);
  return { items: rows.map(toRunDto), page: query.page, pageSize, total };
}

// ---------- Writing ----------

export async function create(ctx: OrgContext, input: CreateRecurringRuleInput) {
  const project = await reachableProject(ctx, input.projectId);
  if (project.archivedAt) {
    throw new AppError(409, 'PROJECT_ARCHIVED', 'This project is archived. Restore it to add a recurring task');
  }
  if ((await repo.countLive(ctx.organization.id)) >= MAX_RECURRING_RULES) {
    throw new AppError(409, 'RECURRING_LIMIT', `A workspace can have at most ${MAX_RECURRING_RULES} recurring tasks`);
  }
  await checkReferences(ctx, project, input);
  const { schedule, data } = columns(ctx, input);
  const nextDueAt = nextPeriodAfter(schedule, new Date())?.dueAt ?? null;

  const id = await prisma.$transaction(async (tx) => {
    const { id } = await repo.createRule(
      {
        ...data,
        organizationId: ctx.organization.id,
        projectId: project.id,
        createdById: ctx.membership.id,
        nextDueAt,
      },
      tx,
    );
    await audit.record(tx, {
      organizationId: ctx.organization.id,
      actorId: ctx.user.id,
      action: 'recurring.created',
      resourceType: 'recurring_rule',
      resourceId: id,
      metadata: { name: input.name, project: project.name, kind: input.kind },
    });
    return id;
  });
  return { rule: await dto(ctx.organization.id, (await repo.findLive(ctx.organization.id, id))!) };
}

export async function update(ctx: OrgContext, id: string, input: UpdateRecurringRuleInput) {
  const row = await loadReachable(ctx, id);
  if (row.project.archivedAt) {
    throw new AppError(409, 'PROJECT_ARCHIVED', 'This project is archived. Restore it to change its recurring tasks');
  }
  await checkReferences(ctx, row.project, input);
  const { schedule, data } = columns(ctx, input);
  // Saving restarts the clock: the next period is the first one after now. Nothing missed while
  // editing is made up. A rule whose creator has left is taken over by whoever fixes it.
  const nextDueAt = row.paused ? null : (nextPeriodAfter(schedule, new Date())?.dueAt ?? null);
  await prisma.$transaction(async (tx) => {
    await repo.updateRule(
      ctx.organization.id,
      id,
      {
        ...data,
        ...(row.paused ? {} : { nextDueAt }),
        ...(row.createdById ? {} : { createdById: ctx.membership.id }),
      },
      tx,
    );
    await audit.record(tx, {
      organizationId: ctx.organization.id,
      actorId: ctx.user.id,
      action: 'recurring.updated',
      resourceType: 'recurring_rule',
      resourceId: id,
      metadata: { name: input.name, project: row.project.name, kind: input.kind },
    });
  });
  return get(ctx, id);
}

export async function pause(ctx: OrgContext, id: string) {
  const row = await loadReachable(ctx, id);
  if (row.paused) return get(ctx, id);
  await prisma.$transaction(async (tx) => {
    await repo.updateRule(
      ctx.organization.id,
      id,
      { paused: true, pauseReason: `Paused by ${ctx.user.name}` },
      tx,
    );
    await audit.record(tx, {
      organizationId: ctx.organization.id,
      actorId: ctx.user.id,
      action: 'recurring.paused',
      resourceType: 'recurring_rule',
      resourceId: id,
      metadata: { name: row.name, project: row.project.name },
    });
  });
  return get(ctx, id);
}

export async function resume(ctx: OrgContext, id: string) {
  const row = await loadReachable(ctx, id);
  if (!row.paused) return get(ctx, id);
  const reason = await blockedReason(row);
  if (reason) throw new AppError(409, 'RECURRING_BLOCKED', `${reason}. Fix that, then resume`);
  const nextDueAt = nextPeriodAfter(scheduleOf(row), new Date())?.dueAt ?? null;
  await prisma.$transaction(async (tx) => {
    await repo.updateRule(
      ctx.organization.id,
      id,
      { paused: false, pauseReason: null, consecutiveFailures: 0, nextDueAt },
      tx,
    );
    await audit.record(tx, {
      organizationId: ctx.organization.id,
      actorId: ctx.user.id,
      action: 'recurring.resumed',
      resourceType: 'recurring_rule',
      resourceId: id,
      metadata: { name: row.name, project: row.project.name },
    });
  });
  return get(ctx, id);
}

export async function remove(ctx: OrgContext, id: string) {
  const row = await loadReachable(ctx, id);
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await repo.updateRule(ctx.organization.id, id, { deletedAt: new Date(), paused: true }, tx);
    await audit.record(tx, {
      organizationId: ctx.organization.id,
      actorId: ctx.user.id,
      action: 'recurring.deleted',
      resourceType: 'recurring_rule',
      resourceId: id,
      metadata: { name: row.name, project: row.project.name },
    });
  });
}

const ranAlready = (status: string, key: string, reason: string | null, issueKey: string | null) =>
  new AppError(
    409,
    'RECURRING_ALREADY_RAN',
    status === 'created'
      ? `The task for ${key} was already created${issueKey ? ` (${issueKey})` : ''}. Run now works once per period`
      : `The period ${key} already has a ${status} run${reason ? `: ${reason}` : ''}. The next period will run on schedule`,
  );

/** Creates the issue for the current period through the same path as the worker. Once per period. */
export async function runNow(ctx: OrgContext, id: string): Promise<RecurringRunNowDto> {
  const row = await loadReachable(ctx, id);
  if (row.paused) {
    throw new AppError(409, 'RECURRING_PAUSED', 'This recurring task is paused. Resume it first');
  }
  if (statusOf(row) === 'ended') {
    throw new AppError(409, 'RECURRING_ENDED', 'This recurring task has ended');
  }
  const now = new Date();
  const period = currentPeriod(scheduleOf(row), now);
  if (!period) throw new AppError(409, 'RECURRING_ENDED', 'This recurring task has no period to run');
  const existing = await repo.findRun(row.id, period.key);
  if (existing) throw ranAlready(existing.status, period.key, existing.reason, existing.issueKey);

  const outcome = await runPeriod(row, period, { source: 'manual', now, actorUserId: ctx.user.id });
  if (outcome.result === 'duplicate') {
    const run = await repo.findRun(row.id, period.key);
    throw ranAlready(run?.status ?? 'created', period.key, run?.reason ?? null, run?.issueKey ?? null);
  }
  if (outcome.result !== 'created') {
    throw new AppError(409, 'RECURRING_CHANGED', 'This recurring task changed. Reload and try again');
  }
  const run = (await repo.findRun(row.id, period.key))!;
  return { run: toRunDto(run), rule: await dto(ctx.organization.id, (await repo.findLive(ctx.organization.id, id))!) };
}
