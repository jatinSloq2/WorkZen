import type { Prisma } from '@prisma/client';
import type {
  AssignIssueInput,
  CreateIssueInput,
  CreateIssueLinkInput,
  IssueAccessDto,
  IssueDetailDto,
  IssueLinkDto,
  IssueListQuery,
  IssueMetaDto,
  IssueCustomValueDto,
  IssueRefDto,
  IssueStatusChangedEvent,
  IssueStatusHistoryDto,
  IssueSummaryDto,
  TransitionIssueInput,
  UpdateIssueInput,
} from '@work/shared';
import {
  MAX_HIERARCHY_DEPTH,
  MAX_ISSUE_LINKS,
  MAX_SUBTASKS,
  OUTBOX_ISSUE_STATUS_CHANGED,
  STARTING_CATEGORIES,
  can,
  isEpicType,
  isOverdue,
  issueKey,
  parseIssueKey,
  progressOf,
  scopeFor,
  todayIn,
} from '@work/shared';
import { AppError, fieldError, isUniqueViolation } from '../../lib/errors';
import { relayOutboxEvent } from '../../jobs/outbox';
import { pageOf, skipTake } from '../../lib/pagination';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as notify from '../notifications/notifications.events';
import * as customFields from '../custom-fields/custom-fields.service';
import { findMember } from '../members/members.repository';
import * as workflows from '../workflows/workflows.service';
import * as workflowsRepo from '../workflows/workflows.repository';
import * as projectsRepo from '../projects/projects.repository';
import { visibleTo as visibleProjectsTo } from '../projects/projects.service';
import { leadsATeamWith } from '../teams/teams.repository';
import { capacityNote } from '../workload/workload.service';
import * as repo from './issues.repository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const notFound = () => new AppError(404, 'ISSUE_NOT_FOUND', 'Issue not found');
export const forbidden = (message = 'You do not have permission to do this') =>
  new AppError(403, 'FORBIDDEN', message);
export const archivedError = () =>
  new AppError(
    409,
    'PROJECT_ARCHIVED',
    'This issue’s project is archived. Restore the project to change it',
  );

export const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
export const toDate = (v: string | null | undefined) => (v ? new Date(`${v}T00:00:00.000Z`) : null);

/** The viewer's issue visibility filter. Reuse it in every later module that reads issues. */
export const visibleTo = (ctx: OrgContext) =>
  repo.visibleIssues(ctx.membership.role, ctx.membership.id);

export const isOrgAdmin = (ctx: OrgContext) =>
  ctx.membership.role === 'owner' || ctx.membership.role === 'admin';

type ProjectBrief = IssueRowProject;
type IssueRowProject = repo.IssueRow['project'];

export const runsProject = (
  ctx: OrgContext,
  p: { ownerId: string | null; managerId: string | null },
) => p.ownerId === ctx.membership.id || p.managerId === ctx.membership.id;

// ---------- DTOs ----------

const person = (p: { id: string; user: { name: string } } | null) =>
  p ? { id: p.id, name: p.user.name } : null;

/** The epic an issue belongs to: its parent, or its parent's parent. Null when it has none. */
function epicOf(row: repo.IssueRow) {
  const hit = [row.parent, row.parent?.parent].find((p) => p && isEpicType(p.type));
  return hit
    ? { id: hit.id, key: issueKey(row.project.key, hit.number), title: hit.title }
    : null;
}

export function toSummary(
  row: repo.IssueRow,
  today: string,
  subtasksDone: number,
  customValues: Record<string, IssueCustomValueDto> = {},
): IssueSummaryDto {
  const due = dateOnly(row.dueDate);
  return {
    id: row.id,
    key: issueKey(row.project.key, row.number),
    number: row.number,
    title: row.title,
    project: { id: row.project.id, key: row.project.key, name: row.project.name },
    type: row.type,
    status: row.status,
    priority: row.priority,
    assignee: person(row.assignee),
    reviewer: person(row.reviewer),
    reporter: person(row.reporter),
    startDate: dateOnly(row.startDate),
    dueDate: due,
    estimateHours: row.estimateHours === null ? null : row.estimateHours.toNumber(),
    labels: row.labels.map((l) => l.label).sort((a, b) => a.name.localeCompare(b.name)),
    parentId: row.parentId,
    epic: epicOf(row),
    subtaskCount: row._count.subtasks,
    subtasksDone,
    progress: row._count.subtasks > 0 ? progressOf(subtasksDone, row._count.subtasks) : null,
    customValues,
    overdue: isOverdue(due, row.status.category, today),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

type LinkedRow = Awaited<ReturnType<typeof repo.listLinks>>[number]['source'];

export const toRef = (i: LinkedRow): IssueRefDto => ({
  id: i.id,
  key: issueKey(i.project.key, i.number),
  title: i.title,
  status: i.status,
});

export function accessTo(ctx: OrgContext, row: repo.IssueRow): IssueAccessDto {
  const { role } = ctx.membership;
  const archived = row.project.archivedAt !== null;
  const scope = scopeFor(role, 'issues.assign');
  const mayDelete =
    can(role, 'issues.create') &&
    (isOrgAdmin(ctx) || runsProject(ctx, row.project) || row.reporterId === ctx.membership.id);
  // A merged issue is read-only: the work continues on the issue it was merged into.
  const frozen = archived || row.mergedIntoId !== null;
  return {
    canEdit: can(role, 'issues.create') && !frozen,
    canAssign: scope !== null && !frozen,
    assignSelfOnly: scope === 'self',
    canDelete: mayDelete && !archived,
    canTransition: can(role, 'issues.create') && !frozen,
    canClone: can(role, 'issues.create') && !frozen,
    canMove: mayDelete && !frozen && row.parentId === null,
    canMerge: mayDelete && !frozen,
  };
}

export async function buildDetail(ctx: OrgContext, row: repo.IssueRow): Promise<IssueDetailDto> {
  const { organization } = ctx;
  const visible = visibleTo(ctx);
  const today = todayIn(organization.timezone);
  const [subtasks, links, parent, level, mergedInto] = await Promise.all([
    repo.listSubtasks(organization.id, row.id, visible),
    repo.listLinks(organization.id, row.id, visible),
    row.parentId ? repo.findVisible(organization.id, { id: row.parentId }, visible) : null,
    row.parentId
      ? repo.chainUp(organization.id, row.parentId).then((chain) => chain.length + 1)
      : 1,
    row.mergedIntoId ? repo.findVisible(organization.id, { id: row.mergedIntoId }, visible) : null,
  ]);
  // The children's own progress too: a story in an epic can have subtasks of its own.
  const [done, values] = await Promise.all([
    repo.doneSubtasks([row.id, ...subtasks.map((s) => s.id)]),
    customFields.valuesFor(
      organization.id,
      [row, ...subtasks].map((r) => ({ id: r.id, projectId: r.projectId })),
    ),
  ]);
  const access = accessTo(ctx, row);
  const linkDtos: IssueLinkDto[] = links.map((l) => {
    const outgoing = l.sourceId === row.id;
    const other = outgoing ? l.target : l.source;
    const type = l.type === 'relates' ? 'relates' : outgoing ? 'blocks' : 'blocked_by';
    return { id: l.id, type, issue: toRef(other) };
  });
  return {
    ...toSummary(row, today, done.get(row.id) ?? 0, values.get(row.id)),
    description: row.description,
    parent: parent
      ? {
          id: parent.id,
          key: issueKey(parent.project.key, parent.number),
          title: parent.title,
          status: parent.status,
        }
      : null,
    subtasks: subtasks.map((s) => toSummary(s, today, done.get(s.id) ?? 0, values.get(s.id))),
    links: linkDtos,
    projectArchived: row.project.archivedAt !== null,
    mergedInto: mergedInto
      ? {
          id: mergedInto.id,
          key: issueKey(mergedInto.project.key, mergedInto.number),
          title: mergedInto.title,
          status: mergedInto.status,
        }
      : null,
    level,
    canAddChildren:
      access.canEdit && level < MAX_HIERARCHY_DEPTH && row._count.subtasks < MAX_SUBTASKS,
    access,
  };
}

// ---------- Finding an issue ----------

/** Turns an id or a key such as "WZ-12" into a filter, or null when it is neither. */
export function refFilter(ref: string): Prisma.IssueWhereInput | null {
  if (UUID.test(ref)) return { id: ref };
  const parsed = parseIssueKey(ref);
  return parsed ? { number: parsed.number, project: { key: parsed.projectKey } } : null;
}

/** An issue the viewer cannot see answers exactly like one that does not exist. */
export async function loadVisible(ctx: OrgContext, ref: string) {
  const where = refFilter(ref);
  if (!where) throw notFound();
  const row = await repo.findVisible(ctx.organization.id, where, visibleTo(ctx));
  if (row) return row;
  // The key of an issue that was moved to another project still finds it.
  const parsed = UUID.test(ref) ? null : parseIssueKey(ref);
  const alias = parsed
    ? await repo.findAlias(ctx.organization.id, parsed.projectKey, parsed.number)
    : null;
  const moved = alias
    ? await repo.findVisible(ctx.organization.id, { id: alias.issueId }, visibleTo(ctx))
    : null;
  if (!moved) throw notFound();
  return moved;
}

export const mergedError = () =>
  new AppError(409, 'ISSUE_MERGED', 'This issue was merged into another one and is read-only');

export async function loadForEdit(ctx: OrgContext, ref: string) {
  const row = await loadVisible(ctx, ref);
  if (!can(ctx.membership.role, 'issues.create')) throw forbidden();
  if (row.project.archivedAt) throw archivedError();
  if (row.mergedIntoId) throw mergedError();
  return row;
}

export async function get(ctx: OrgContext, ref: string) {
  return buildDetail(ctx, await loadVisible(ctx, ref));
}

// ---------- Setup ----------

export async function meta(ctx: OrgContext): Promise<IssueMetaDto> {
  const { organization } = ctx;
  const [types, statuses, labels] = await Promise.all([
    repo.listIssueTypes(organization.id),
    repo.listDefaultStatuses(organization.id),
    repo.listLabels(organization.id),
  ]);
  return {
    types: types.map((t) => ({ id: t.id, name: t.name, icon: t.icon })),
    statuses: statuses.map((s) => ({ id: s.id, name: s.name, category: s.category })),
    labels: labels.map((l) => ({ id: l.id, name: l.name, color: l.color })),
  };
}

// ---------- List ----------

function orderFor(query: IssueListQuery): Prisma.IssueOrderByWithRelationInput[] {
  const { sort, order } = query;
  if (sort === 'created') return [{ createdAt: order }, { id: 'asc' }];
  if (sort === 'due') return [{ dueDate: order }, { updatedAt: 'desc' }, { id: 'asc' }];
  // The priority column is an ENUM in low, medium, high, urgent order, so desc is urgent first.
  if (sort === 'priority') return [{ priority: order }, { updatedAt: 'desc' }, { id: 'asc' }];
  if (sort === 'title') return [{ title: order }, { id: 'asc' }];
  if (sort === 'key') return [{ project: { key: order } }, { number: order }, { id: 'asc' }];
  return [{ updatedAt: order }, { id: 'asc' }];
}

export async function list(ctx: OrgContext, query: IssueListQuery) {
  const { organization, membership } = ctx;
  const today = todayIn(organization.timezone);
  const me = (v: string) => (v === 'me' ? membership.id : v);
  const keyed = query.q ? parseIssueKey(query.q) : null;
  const customFilters = await customFields.filtersFor(organization.id, query.cf ?? []);

  const where: Prisma.IssueWhereInput = {
    AND: [
      { organizationId: organization.id },
      visibleTo(ctx),
      // A merged issue lives on in the issue it was merged into.
      { mergedIntoId: null },
      // Issues of an archived project stay out of workspace-wide lists, but show in that project.
      query.projectId ? { projectId: query.projectId } : { project: { archivedAt: null } },
      ...(query.q
        ? [
            {
              OR: [
                { title: { contains: query.q } },
                ...(keyed ? [{ number: keyed.number, project: { key: keyed.projectKey } }] : []),
              ],
            },
          ]
        : []),
      ...(query.statusId ? [{ statusId: query.statusId }] : []),
      ...(query.category ? [{ status: { category: query.category } }] : []),
      ...(query.typeId ? [{ typeId: query.typeId }] : []),
      ...(query.priority ? [{ priority: query.priority }] : []),
      ...(query.assignee
        ? [{ assigneeId: query.assignee === 'none' ? null : me(query.assignee) }]
        : []),
      ...(query.reporter ? [{ reporterId: me(query.reporter) }] : []),
      ...(query.labelId ? [{ labels: { some: { labelId: query.labelId } } }] : []),
      ...(query.state === 'open' ? [{ status: { category: { not: 'done' as const } } }] : []),
      ...(query.state === 'closed' ? [{ status: { category: 'done' as const } }] : []),
      ...(query.overdue === '1'
        ? [
            {
              dueDate: { lt: toDate(today)! },
              status: { category: { not: 'done' as const } },
            },
          ]
        : []),
      ...(query.topLevel === '1' ? [{ parentId: null }] : []),
      ...(query.parentId ? [{ parentId: query.parentId }] : []),
      // Everything under an epic, at any depth (its stories and their subtasks).
      ...(query.epicId
        ? [{ OR: [{ parentId: query.epicId }, { parent: { parentId: query.epicId } }] }]
        : []),
      // Each cf=<fieldId>:<value> must hold; an unknown field or a bad value answers 422.
      ...customFilters,
    ],
  };
  const { rows, total } = await repo.listIssues(
    where,
    orderFor(query),
    skipTake(query.page, query.pageSize),
  );
  const [done, values] = await Promise.all([
    repo.doneSubtasks(rows.filter((r) => r._count.subtasks > 0).map((r) => r.id)),
    customFields.valuesFor(
      organization.id,
      rows.map((r) => ({ id: r.id, projectId: r.projectId })),
    ),
  ]);
  return pageOf(
    rows.map((r) => toSummary(r, today, done.get(r.id) ?? 0, values.get(r.id))),
    total,
    query.page,
    query.pageSize,
  );
}

// ---------- Checks shared by the writes ----------

export async function belongsToProject(ctx: OrgContext, project: ProjectBrief) {
  if (runsProject(ctx, project)) return true;
  const via = await projectsRepo.belongingVia(ctx.organization.id, ctx.membership.id, [project.id]);
  return via.has(project.id);
}

/** Whether `member` can open the project. Someone who cannot see a private project cannot work in it. */
export const seesProject = async (organizationId: string, projectId: string, member: MemberBrief) =>
  (await projectsRepo.findVisible(
    organizationId,
    projectId,
    projectsRepo.visibleProjects(member.role, member.id),
  )) !== null;

type MemberBrief = { id: string; role: string };

/**
 * Checks that the caller may put `targetId` on the issue, or clear it with null, and that the
 * target can work on it. The scope is the plan's "Assign issues" row: owners and admins
 * anyone; managers within projects they belong to; team leads within their own teams;
 * employees themselves only.
 */
export async function resolveAssignee(
  ctx: OrgContext,
  project: ProjectBrief,
  targetId: string | null,
  current: string | null,
) {
  const { organization, membership } = ctx;
  const scope = scopeFor(membership.role, 'issues.assign');
  if (!scope) throw forbidden();

  if (targetId === null) {
    const mine = current === membership.id;
    const reaches =
      scope === 'all' ||
      mine ||
      current === null ||
      (scope === 'project' && (await belongsToProject(ctx, project))) ||
      (scope === 'team' && (await leadsATeamWith(organization.id, membership.id, current)));
    if (!reaches) throw forbidden('You cannot change who this issue is assigned to');
    return null;
  }

  const member = await findMember(organization.id, targetId);
  if (!member) {
    throw fieldError(422, 'VALIDATION_FAILED', 'assigneeId', 'Choose someone from this workspace');
  }
  if (!can(member.role, 'issues.create')) {
    throw fieldError(
      422,
      'ASSIGNEE_NOT_ELIGIBLE',
      'assigneeId',
      `${member.user.name} has read-only access and cannot be assigned work`,
    );
  }
  if (!(await seesProject(organization.id, project.id, member))) {
    throw fieldError(
      422,
      'ASSIGNEE_CANNOT_SEE_PROJECT',
      'assigneeId',
      `${member.user.name} cannot see this private project. Add them to it first`,
    );
  }

  const self = member.id === membership.id;
  if (scope === 'self' && !self) throw forbidden('You can only assign issues to yourself');
  if (
    scope === 'team' &&
    !self &&
    !(await leadsATeamWith(organization.id, membership.id, member.id))
  ) {
    throw forbidden('Team leads assign work to people in their own teams');
  }
  if (scope === 'project' && !(await belongsToProject(ctx, project))) {
    throw forbidden('Managers assign work in the projects they belong to');
  }
  return member;
}

/** A reviewer must be someone who can approve work and can see the project. */
async function resolveReviewer(organizationId: string, projectId: string, reviewerId: string) {
  const member = await findMember(organizationId, reviewerId);
  if (!member) {
    throw fieldError(422, 'VALIDATION_FAILED', 'reviewerId', 'Choose someone from this workspace');
  }
  if (!can(member.role, 'work.approve')) {
    throw fieldError(
      422,
      'REVIEWER_NOT_ELIGIBLE',
      'reviewerId',
      `${member.user.name} has read-only access and cannot review work`,
    );
  }
  if (!(await seesProject(organizationId, projectId, member))) {
    throw fieldError(
      422,
      'REVIEWER_CANNOT_SEE_PROJECT',
      'reviewerId',
      `${member.user.name} cannot see this private project. Add them to it first`,
    );
  }
  return member;
}

export async function resolveLabels(organizationId: string, ids: string[]) {
  const found = await repo.findLabelIds(organizationId, ids);
  if (found.length !== ids.length) {
    throw fieldError(422, 'VALIDATION_FAILED', 'labelIds', 'Choose labels from this workspace');
  }
  return ids;
}

async function resolveType(organizationId: string, typeId: string | undefined) {
  const type = typeId
    ? await repo.findIssueType(organizationId, typeId)
    : (await repo.listIssueTypes(organizationId))[0];
  if (!type) throw fieldError(422, 'VALIDATION_FAILED', 'typeId', 'Choose a type');
  return type;
}

// ---------- Hierarchy ----------

const tooDeep = () =>
  fieldError(
    422,
    'HIERARCHY_TOO_DEEP',
    'parentId',
    `Issues can be nested ${MAX_HIERARCHY_DEPTH} levels deep: an epic, its stories or tasks, and their subtasks`,
  );

/** An epic is the top of the tree, so it can never sit under another issue. */
function assertEpicOnTop(isEpic: boolean, parentId: string | null, field: 'parentId' | 'typeId') {
  if (isEpic && parentId) {
    throw fieldError(
      422,
      'EPIC_CANNOT_HAVE_PARENT',
      field,
      'An epic sits at the top level and cannot have a parent',
    );
  }
}

/**
 * Finds the issue the caller wants to put work under and checks that the placement is allowed:
 * the parent is visible (404 otherwise), in the same project, not the issue itself or one of its
 * own descendants, and the whole subtree still fits in MAX_HIERARCHY_DEPTH levels.
 * `self` is the issue being moved; leave it out for a new issue.
 */
async function resolveParent(
  ctx: OrgContext,
  parentId: string,
  opts: { projectId?: string; self?: { id: string } },
) {
  const { organization } = ctx;
  const parent = await repo.findVisible(organization.id, { id: parentId }, visibleTo(ctx));
  if (!parent) throw notFound();
  if (parent.mergedIntoId) throw mergedError();
  if (opts.projectId && opts.projectId !== parent.projectId) {
    throw fieldError(
      422,
      'VALIDATION_FAILED',
      'projectId',
      'A child issue belongs to its parent’s project',
    );
  }
  const chain = await repo.chainUp(organization.id, parent.id);
  if (opts.self && chain.some((link) => link.id === opts.self!.id)) {
    throw fieldError(
      422,
      'HIERARCHY_LOOP',
      'parentId',
      'An issue cannot be placed under itself or under one of its own children',
    );
  }
  const below = opts.self ? await repo.subtreeHeight(organization.id, opts.self.id) : 0;
  if (chain.length + 1 + below > MAX_HIERARCHY_DEPTH) throw tooDeep();
  if (parent._count.subtasks >= MAX_SUBTASKS) {
    throw new AppError(409, 'SUBTASK_LIMIT', `An issue can have up to ${MAX_SUBTASKS} children`);
  }
  return parent;
}

// ---------- Writes ----------

export async function create(ctx: OrgContext, input: CreateIssueInput) {
  const { organization, membership, user } = ctx;

  const type = await resolveType(organization.id, input.typeId);
  assertEpicOnTop(isEpicType(type), input.parentId ?? null, 'typeId');

  let projectId = input.projectId!;
  if (input.parentId) {
    const parent = await resolveParent(ctx, input.parentId, { projectId: input.projectId });
    projectId = parent.projectId;
  }

  const project = await projectsRepo.findVisible(
    organization.id,
    projectId,
    visibleProjectsTo(ctx),
  );
  if (!project) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  if (project.archivedAt) throw archivedError();

  const statuses = await repo.listDefaultStatuses(organization.id);
  if (statuses.length === 0) {
    throw new AppError(500, 'ISSUE_SETUP_MISSING', 'This workspace has no workflow set up');
  }
  const status = input.statusId ? statuses.find((s) => s.id === input.statusId) : statuses[0];
  if (!status) throw fieldError(422, 'VALIDATION_FAILED', 'statusId', 'Choose a status');
  if (!STARTING_CATEGORIES.includes(status.category)) {
    throw fieldError(
      422,
      'VALIDATION_FAILED',
      'statusId',
      'A new issue starts in Backlog or To Do',
    );
  }

  const assignee = input.assigneeId
    ? await resolveAssignee(ctx, project, input.assigneeId, null)
    : null;
  const reviewer = input.reviewerId
    ? await resolveReviewer(organization.id, project.id, input.reviewerId)
    : null;
  const labelIds = await resolveLabels(organization.id, input.labelIds ?? []);
  // Values are checked against the fields of this project, and every required field must be given.
  const fieldValues = await customFields.prepare(ctx, project.id, input.customFields);
  customFields.assertRequiredOnCreate(fieldValues);

  const outboxIds: string[] = []; // Phase 8B: assignment event, relayed after the commit
  const id = await prisma.$transaction(async (tx) => {
    const number = await repo.nextIssueNumber(project.id, tx);
    const row = await repo.createIssue(
      {
        organizationId: organization.id,
        projectId: project.id,
        number,
        typeId: type.id,
        statusId: status.id,
        parentId: input.parentId ?? null,
        title: input.title,
        description: input.description ?? null,
        priority: input.priority,
        assigneeId: assignee?.id ?? null,
        reviewerId: reviewer?.id ?? null,
        reporterId: membership.id,
        startDate: toDate(input.startDate),
        dueDate: toDate(input.dueDate),
        estimateHours: input.estimateHours ?? null,
      },
      tx,
    );
    await repo.replaceLabels(organization.id, row.id, labelIds, tx);
    await customFields.save(tx, organization.id, row.id, fieldValues);
    // The starting point of the status history: no "from", just where the issue began.
    await workflowsRepo.insertHistory(
      {
        organizationId: organization.id,
        issueId: row.id,
        fromStatusId: null,
        toStatusId: status.id,
        actorId: user.id,
      },
      tx,
    );
    const key = issueKey(project.key, number);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'issue.created',
      resourceType: 'issue',
      resourceId: row.id,
      metadata: { key, title: row.title, project: project.name, parent: input.parentId ?? null },
    });
    if (assignee) {
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'issue.assigned',
        resourceType: 'issue',
        resourceId: row.id,
        metadata: {
          key,
          title: row.title,
          from: null,
          to: { id: assignee.id, name: assignee.user.name },
        },
      });
      outboxIds.push(
        ...(await notify.recordAssigned(tx, {
          organizationId: organization.id,
          issueId: row.id,
          actorId: membership.id,
          fromId: null,
          toId: assignee.id,
        })),
      );
    }
    return row.id;
  });
  await notify.relayEvents(outboxIds);
  return get(ctx, id);
}

export async function update(ctx: OrgContext, ref: string, input: UpdateIssueInput) {
  const { organization, user } = ctx;
  const row = await loadForEdit(ctx, ref);

  const newType =
    input.typeId !== undefined && input.typeId !== row.type.id
      ? await resolveType(organization.id, input.typeId)
      : row.type;
  const parentChanged = input.parentId !== undefined && (input.parentId ?? null) !== row.parentId;
  const finalParentId = input.parentId !== undefined ? input.parentId : row.parentId;
  assertEpicOnTop(isEpicType(newType), finalParentId, parentChanged ? 'parentId' : 'typeId');
  if (parentChanged && input.parentId) {
    await resolveParent(ctx, input.parentId, { projectId: row.project.id, self: { id: row.id } });
  }
  if (input.reviewerId && input.reviewerId !== row.reviewer?.id) {
    await resolveReviewer(organization.id, row.project.id, input.reviewerId);
  }
  const labelIds =
    input.labelIds !== undefined ? await resolveLabels(organization.id, input.labelIds) : undefined;

  // Each date may be sent alone, so the order is checked against what the issue will hold.
  const start = input.startDate !== undefined ? input.startDate : dateOnly(row.startDate);
  const due = input.dueDate !== undefined ? input.dueDate : dateOnly(row.dueDate);
  if (start && due && due < start) {
    throw fieldError(
      422,
      'VALIDATION_FAILED',
      'dueDate',
      'The due date cannot be before the start date',
    );
  }

  const changes: string[] = [];
  const data: Prisma.IssueUncheckedUpdateInput = {};
  if (input.title !== undefined && input.title !== row.title) {
    data.title = input.title;
    changes.push('title');
  }
  if (input.description !== undefined && input.description !== row.description) {
    data.description = input.description;
    changes.push('description');
  }
  if (input.typeId !== undefined && input.typeId !== row.type.id) {
    data.typeId = input.typeId;
    changes.push('type');
  }
  if (parentChanged) {
    data.parentId = input.parentId ?? null;
    changes.push('parent');
  }
  if (input.priority !== undefined && input.priority !== row.priority) {
    data.priority = input.priority;
    changes.push('priority');
  }
  if (input.reviewerId !== undefined && (input.reviewerId ?? null) !== (row.reviewer?.id ?? null)) {
    data.reviewerId = input.reviewerId ?? null;
    changes.push('reviewer');
  }
  if (input.startDate !== undefined && input.startDate !== dateOnly(row.startDate)) {
    data.startDate = toDate(input.startDate);
    changes.push('start date');
  }
  if (input.dueDate !== undefined && input.dueDate !== dateOnly(row.dueDate)) {
    data.dueDate = toDate(input.dueDate);
    changes.push('due date');
  }
  const currentEstimate = row.estimateHours === null ? null : row.estimateHours.toNumber();
  if (input.estimateHours !== undefined && (input.estimateHours ?? null) !== currentEstimate) {
    data.estimateHours = input.estimateHours ?? null;
    changes.push('estimate');
  }
  const currentLabels = row.labels.map((l) => l.label.id).sort();
  const labelsChanged =
    labelIds !== undefined && [...labelIds].sort().join(',') !== currentLabels.join(',');
  if (labelsChanged) changes.push('labels');
  const fieldValues =
    input.customFields !== undefined
      ? await customFields.prepare(ctx, row.project.id, input.customFields)
      : null;
  if (fieldValues) {
    // A required field may be changed but not emptied.
    customFields.assertNotCleared(fieldValues);
    if (fieldValues.changes.length > 0) changes.push('custom fields');
  }

  if (changes.length > 0) {
    await prisma.$transaction(async (tx) => {
      // updatedAt moves even when only the labels changed.
      await repo.updateIssue(row.id, data, tx);
      if (labelsChanged) await repo.replaceLabels(organization.id, row.id, labelIds!, tx);
      if (fieldValues) await customFields.save(tx, organization.id, row.id, fieldValues);
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'issue.updated',
        resourceType: 'issue',
        resourceId: row.id,
        metadata: {
          key: issueKey(row.project.key, row.number),
          title: input.title ?? row.title,
          fields: changes,
        },
      });
    });
  }
  return get(ctx, row.id);
}

export async function assign(ctx: OrgContext, ref: string, input: AssignIssueInput) {
  const row = await loadVisible(ctx, ref);
  if (row.project.archivedAt) throw archivedError();
  if (row.mergedIntoId) throw mergedError();
  if (!scopeFor(ctx.membership.role, 'issues.assign')) throw forbidden();

  if (input.assigneeId === (row.assignee?.id ?? null)) return buildDetail(ctx, row);

  const target = await resolveAssignee(
    ctx,
    row.project,
    input.assigneeId,
    row.assignee?.id ?? null,
  );
  // Phase 10: note the new assignee's projected workload in the log. It never blocks the change.
  const capacity = target ? await capacityNote(ctx, row.id, target.id) : null;
  let outboxIds: string[] = []; // Phase 8B
  await prisma.$transaction(async (tx) => {
    outboxIds = await writeAssignment(ctx, tx, row, target, capacity);
  });
  await notify.relayEvents(outboxIds);
  return get(ctx, row.id);
}

/**
 * The write half of `assign`: the new assignee, the `issue.assigned` outbox event (Phase 8B) and
 * the activity entry, inside the caller's transaction. Phase 13B offboarding calls it once per
 * issue so a hand-over writes exactly what a normal assignment writes. The caller has already
 * checked who may assign whom (`resolveAssignee`) and relays the returned outbox ids after the
 * commit. It never touches the status.
 */
export async function writeAssignment(
  ctx: OrgContext,
  tx: Prisma.TransactionClient,
  issue: {
    id: string;
    title: string;
    number: number;
    project: { key: string };
    assignee: { id: string; user: { name: string } } | null;
  },
  target: { id: string; user: { name: string } } | null,
  capacity?: object | null,
): Promise<string[]> {
  const { organization, user } = ctx;
  await repo.updateIssue(issue.id, { assigneeId: target?.id ?? null }, tx);
  const outboxIds = await notify.recordAssigned(tx, {
    organizationId: organization.id,
    issueId: issue.id,
    actorId: ctx.membership.id,
    fromId: issue.assignee?.id ?? null,
    toId: target?.id ?? null,
  });
  await audit.record(tx, {
    organizationId: organization.id,
    actorId: user.id,
    action: 'issue.assigned',
    resourceType: 'issue',
    resourceId: issue.id,
    metadata: {
      key: issueKey(issue.project.key, issue.number),
      title: issue.title,
      from: issue.assignee ? { id: issue.assignee.id, name: issue.assignee.user.name } : null,
      to: target ? { id: target.id, name: target.user.name } : null,
      ...(capacity ? { capacity } : {}),
    },
  });
  return outboxIds;
}

/**
 * The one place an issue's status changes, shared by the single and the bulk route. It takes an
 * issue the caller has already loaded and may edit. Returns false when nothing changed.
 *
 * Rules, in order (workflows.service holds the first group):
 *   1. the move exists in the workflow, and the project has not turned that stage off
 *   2. a reason is given where the move needs one (a move back)
 *   3. the issue is not blocked when the move goes forward (open blockers, Phase 9)
 *   4. Done has an approval when the project requires review
 *   5. a parent has no open children, unless the project allows it (Phase 6)
 *   6. every required custom field has a value (Phase 6)
 * Then ONE transaction updates the issue, writes the history row, the activity entry and the
 * outbox event for notifications. The outbox is handed to the queue after the commit.
 */
export type TransitionOptions = {
  /**
   * Phase 9. Runs inside the same transaction, after the status and its history are written, so a
   * review entry (or any record that belongs to this move) and its outbox events commit or fail
   * together with the move. Return the ids of the outbox events it wrote: they are handed to the
   * queue after the commit, like the status event.
   */
  within?: (tx: Prisma.TransactionClient) => Promise<string[] | void>;
};

export async function applyTransition(
  ctx: OrgContext,
  row: repo.IssueRow,
  statusId: string,
  reason?: string,
  options?: TransitionOptions,
) {
  const { organization, user } = ctx;
  const key = issueKey(row.project.key, row.number);
  if (statusId === row.status.id) return false;

  const { from, target, reason: cleanReason } = await workflows.assertMoveAllowed({
    organizationId: organization.id,
    issue: { id: row.id, key, statusId: row.status.id },
    project: row.project,
    targetStatusId: statusId,
    reason,
  });

  if (target.category === 'done' && !row.project.allowDoneWithOpenChildren) {
    const open = await repo.countOpenChildren(organization.id, row.id);
    if (open > 0) {
      throw fieldError(
        409,
        'OPEN_CHILDREN',
        'statusId',
        `${key} still has ${open} open child ${open === 1 ? 'issue' : 'issues'}. Finish them first`,
      );
    }
  }

  // Required custom fields must hold a value before the status can change.
  await customFields.assertFilledForTransition(ctx, row.project.id, row.id);

  const event: IssueStatusChangedEvent = {
    issueId: row.id,
    key,
    title: row.title,
    projectId: row.project.id,
    from: { id: from.id, name: from.name },
    to: { id: target.id, name: target.name },
    actorUserId: user.id,
    reason: cleanReason,
    assigneeId: row.assignee?.id ?? null,
    reporterId: row.reporter?.id ?? null,
    reviewerId: row.reviewer?.id ?? null,
  };

  const eventIds = await prisma.$transaction(async (tx) => {
    // Only moves the issue if it is still where this request saw it.
    const moved = await repo.moveStatus(organization.id, row.id, from.id, target.id, tx);
    if (!moved) {
      throw new AppError(
        409,
        'ISSUE_CHANGED',
        `${key} was changed by someone else. Reload it and try again`,
      );
    }
    await workflowsRepo.insertHistory(
      {
        organizationId: organization.id,
        issueId: row.id,
        fromStatusId: from.id,
        toStatusId: target.id,
        actorId: user.id,
        reason: cleanReason,
      },
      tx,
    );
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'issue.transitioned',
      resourceType: 'issue',
      resourceId: row.id,
      metadata: {
        key,
        title: row.title,
        from: from.name,
        to: target.name,
        ...(cleanReason ? { reason: cleanReason } : {}),
      },
    });
    const outbox = await workflowsRepo.createOutboxEvent(
      {
        organizationId: organization.id,
        type: OUTBOX_ISSUE_STATUS_CHANGED,
        payload: event as unknown as Prisma.InputJsonValue,
      },
      tx,
    );
    const extra = (await options?.within?.(tx)) ?? [];
    return [outbox.id, ...extra];
  });
  // After the commit. A failure here is harmless: the sweep finds the unprocessed event.
  for (const id of eventIds) await relayOutboxEvent(id);
  return true;
}

/** The status history of an issue the caller can see, newest first. */
export async function statusHistory(ctx: OrgContext, ref: string): Promise<IssueStatusHistoryDto[]> {
  const row = await loadVisible(ctx, ref);
  const rows = await workflowsRepo.listHistory(ctx.organization.id, row.id);
  return rows.map((h) => ({
    id: h.id,
    from: h.from,
    to: h.to,
    actor: h.actor,
    reason: h.reason,
    createdAt: h.createdAt.toISOString(),
  }));
}

export async function transition(ctx: OrgContext, ref: string, input: TransitionIssueInput) {
  const row = await loadForEdit(ctx, ref);
  await applyTransition(ctx, row, input.statusId, input.reason);
  return get(ctx, row.id);
}

/**
 * Moves an issue the caller has already loaded to the trash, with everything below it. The
 * single and the bulk route both call this, so the permission rule lives in one place.
 */
export async function trashRow(ctx: OrgContext, row: repo.IssueRow) {
  const { organization, user, membership } = ctx;
  if (row.project.archivedAt) throw archivedError();
  if (!accessTo(ctx, row).canDelete) throw forbidden();
  await prisma.$transaction(async (tx) => {
    const count = await repo.softDelete(organization.id, row.id, new Date(), membership.id, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'issue.deleted',
      resourceType: 'issue',
      resourceId: row.id,
      metadata: {
        key: issueKey(row.project.key, row.number),
        title: row.title,
        project: row.project.name,
        subtasks: count - 1,
      },
    });
  });
}

export async function remove(ctx: OrgContext, ref: string) {
  await trashRow(ctx, await loadVisible(ctx, ref));
}

// ---------- Links ----------

/** True when following "blocks" from `from` reaches `to`. Capped, so a huge chain cannot stall a request. */
export async function blocksChainReaches(organizationId: string, from: string, to: string) {
  const seen = new Set<string>([from]);
  let frontier = [from];
  while (frontier.length > 0 && seen.size < 1000) {
    const next = (await repo.blockedBy(organizationId, frontier)).filter((id) => !seen.has(id));
    if (next.includes(to)) return true;
    next.forEach((id) => seen.add(id));
    frontier = next;
  }
  return false;
}

export async function addLink(ctx: OrgContext, ref: string, input: CreateIssueLinkInput) {
  const { organization, user } = ctx;
  const row = await loadForEdit(ctx, ref);

  const otherFilter = refFilter(input.issue);
  const other = otherFilter
    ? await repo.findVisible(organization.id, otherFilter, visibleTo(ctx))
    : null;
  if (!other) {
    throw fieldError(422, 'ISSUE_NOT_FOUND', 'issue', 'No issue in this workspace has that key');
  }
  if (other.id === row.id) {
    throw fieldError(422, 'LINK_TO_SELF', 'issue', 'An issue cannot be linked to itself');
  }
  if (other.project.archivedAt) throw archivedError();
  if ((await repo.countLinks(organization.id, row.id)) >= MAX_ISSUE_LINKS) {
    throw new AppError(409, 'LINK_LIMIT', `An issue can have up to ${MAX_ISSUE_LINKS} links`);
  }

  let sourceId = row.id;
  let targetId = other.id;
  let type: 'blocks' | 'relates' = 'blocks';
  if (input.type === 'blocked_by') [sourceId, targetId] = [other.id, row.id];
  if (input.type === 'relates') {
    type = 'relates';
    // Stored once, smaller id first, so "A relates to B" and "B relates to A" are the same row.
    if (row.id > other.id) [sourceId, targetId] = [other.id, row.id];
  }

  const exists =
    (await repo.findExistingLink(organization.id, sourceId, targetId, type)) !== null ||
    (type === 'blocks' &&
      (await repo.findExistingLink(organization.id, targetId, sourceId, 'blocks')) !== null);
  if (exists) {
    throw new AppError(409, 'LINK_EXISTS', 'These issues are already linked that way', {
      issue: ['These issues are already linked that way'],
    });
  }
  if (type === 'blocks' && (await blocksChainReaches(organization.id, targetId, sourceId))) {
    throw fieldError(
      409,
      'LINK_CYCLE',
      'issue',
      'That would make a loop: each issue would end up waiting on the other',
    );
  }

  try {
    await prisma.$transaction(async (tx) => {
      await repo.createLink({ organizationId: organization.id, sourceId, targetId, type }, tx);
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'issue.link_added',
        resourceType: 'issue',
        resourceId: row.id,
        metadata: {
          key: issueKey(row.project.key, row.number),
          title: row.title,
          type: input.type,
          other: { key: issueKey(other.project.key, other.number), title: other.title },
        },
      });
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw fieldError(409, 'LINK_EXISTS', 'issue', 'These issues are already linked that way');
    }
    throw err;
  }
  return get(ctx, row.id);
}

export async function removeLink(ctx: OrgContext, ref: string, linkId: string) {
  const { organization, user } = ctx;
  const row = await loadForEdit(ctx, ref);
  const link = UUID.test(linkId) ? await repo.findLink(organization.id, linkId) : null;
  if (!link || (link.sourceId !== row.id && link.targetId !== row.id)) {
    throw new AppError(404, 'LINK_NOT_FOUND', 'Link not found');
  }
  const otherId = link.sourceId === row.id ? link.targetId : link.sourceId;
  const other = await repo.briefOf(organization.id, otherId);
  await prisma.$transaction(async (tx) => {
    await repo.deleteLink(link.id, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'issue.link_removed',
      resourceType: 'issue',
      resourceId: row.id,
      metadata: {
        key: issueKey(row.project.key, row.number),
        title: row.title,
        other: other
          ? { key: issueKey(other.project.key, other.number), title: other.title }
          : null,
      },
    });
  });
  return get(ctx, row.id);
}
