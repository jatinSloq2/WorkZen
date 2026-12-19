import type { Prisma } from '@prisma/client';
import type {
  CreatedFromTemplateDto,
  CreatedIssueDto,
  CustomFieldValuesInput,
  IssueTemplateNodeDto,
} from '@work/shared';
import {
  MAX_HIERARCHY_DEPTH,
  MAX_TEMPLATE_ISSUES,
  MAX_TEMPLATE_TEXT,
  STARTING_CATEGORIES,
  can,
  descriptionText,
  expandVariables,
  isEpicType,
  issueKey,
  issueTitleSchema,
  shiftDate,
  templateVariables,
} from '@work/shared';
import { AppError, fieldError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as customFields from '../custom-fields/custom-fields.service';
import * as customFieldsRepo from '../custom-fields/custom-fields.repository';
import * as issuesRepo from '../issues/issues.repository';
import {
  archivedError,
  resolveAssignee,
  resolveLabels,
  toDate,
} from '../issues/issues.service';
import * as notify from '../notifications/notifications.events';
import { findMembership } from '../organizations/organizations.repository';
import { visibleTo as visibleProjectsTo } from '../projects/projects.service';
import * as projectsRepo from '../projects/projects.repository';
import * as workflowsRepo from '../workflows/workflows.repository';
import * as repo from './issue-templates.repository';
import { templateNotFound, treeOf } from './issue-templates.service';

type Db = Prisma.TransactionClient;

export type CreateIssuesFromTemplateParams = {
  organizationId: string;
  templateId: string;
  /**
   * The person the issues are created for. They become the reporter, and their role and what they
   * can see decide what is allowed, exactly as if they had sent the request themselves.
   */
  actorUserId: string;
  projectId: string;
  overrides?: {
    /** Replaces the title pattern of the first issue. May hold variables. */
    title?: string;
    /** Assigns the first issue. Checked with the normal assignment rules. */
    assigneeId?: string | null;
    /** Replaces the due date worked out from the template; null clears it. */
    dueDate?: string | null;
    /** Values by custom field id. They win over the template's own. */
    customFields?: CustomFieldValuesInput;
  };
  /** The instant used for {{date}}, {{week}}, {{month}} and the due dates. Defaults to now. */
  now?: Date;
};

export type CreatedFromTemplate = CreatedFromTemplateDto & {
  /**
   * Outbox rows written for the new issues. Empty when this function opened (and committed) its own
   * transaction, because it has already relayed them. When the caller passes `tx`, the caller must
   * call `relayEvents(outboxIds)` from notifications.events after its transaction commits.
   */
  outboxIds: string[];
};

type Planned = {
  path: string;
  level: number;
  parentIndex: number | null;
  title: string;
  description: string | null;
  typeId: string;
  priority: IssueTemplateNodeDto['priority'];
  estimateHours: number | null;
  dueDate: Date | null;
  labelIds: string[];
  values: customFields.PreparedValues;
};

function flatten(
  node: IssueTemplateNodeDto,
  path: string,
  level: number,
  parentIndex: number | null,
  out: { path: string; level: number; parentIndex: number | null; node: IssueTemplateNodeDto }[],
) {
  const index = out.length;
  out.push({ path, level, parentIndex, node });
  node.children.forEach((child, i) =>
    flatten(child, `${path}children.${i}.`, level + 1, index, out),
  );
}

const rawIsEmpty = (v: unknown) =>
  v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/**
 * Creates the issue of a template and every subtask below it, in order, in ONE transaction. If any
 * part fails nothing is created, and no number, history row, audit entry or event is left behind.
 *
 * It does not depend on a request. The caller names the organization and the person; the function
 * loads the membership itself and applies the same checks as POST /issues: the project must be
 * visible and not archived, the person must be allowed to create issues, an assignee must be
 * assignable, labels and custom fields must be valid, required custom fields must be filled.
 *
 * The existing `issues.service.create` opens its own transaction and reads parents through the
 * shared client, so it cannot join a transaction or see a parent that is not committed yet. This
 * function therefore repeats its write steps with the same repository calls, in the same order,
 * inside the transaction it controls (see docs/decisions.md, Phase 12A-1). tests/issue-templates
 * compares its rows with the ones POST /issues writes.
 *
 * With `tx`, everything runs in the caller's transaction and the caller relays `outboxIds` after
 * the commit. Without it, the function opens, commits and relays by itself.
 */
export async function createIssuesFromTemplate(
  params: CreateIssuesFromTemplateParams,
  tx?: Db,
): Promise<CreatedFromTemplate> {
  const db: Db = tx ?? prisma;
  const { organizationId, templateId, actorUserId, projectId } = params;

  // ----- Who is acting. No request object: the organization and the person are enough.
  const [found, user] = await Promise.all([
    findMembership(organizationId, actorUserId),
    db.user.findUnique({ where: { id: actorUserId } }),
  ]);
  if (!found || !user) {
    throw new AppError(404, 'ORGANIZATION_NOT_FOUND', 'Workspace not found');
  }
  const { organization, ...membership } = found;
  const ctx: OrgContext = { user, organization, membership };
  if (!can(membership.role, 'issues.create')) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to do this');
  }

  // ----- The project first, so a private project the person cannot open is a plain 404.
  const project = await projectsRepo.findVisible(organization.id, projectId, visibleProjectsTo(ctx));
  if (!project) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  if (project.archivedAt) throw archivedError();

  // ----- The template. One answer for "no such template" and "not for this project".
  const template = await repo.findLive(organization.id, templateId, db);
  if (
    !template ||
    (template.scope === 'projects' && !template.projects.some((l) => l.projectId === project.id))
  ) {
    throw templateNotFound();
  }

  // ----- Plan: expand and check every issue before anything is written.
  const flat: Parameters<typeof flatten>[4] = [];
  flatten(treeOf(template), '', 1, null, flat);
  if (flat.length > MAX_TEMPLATE_ISSUES) {
    throw new AppError(422, 'TEMPLATE_TOO_LARGE', `A template creates at most ${MAX_TEMPLATE_ISSUES} issues`);
  }
  if (flat.some((f) => f.level > MAX_HIERARCHY_DEPTH)) {
    throw fieldError(
      422,
      'HIERARCHY_TOO_DEEP',
      'parentId',
      `Issues can be nested ${MAX_HIERARCHY_DEPTH} levels deep`,
    );
  }

  const values = templateVariables({
    timezone: organization.timezone,
    now: params.now ?? new Date(),
    projectName: project.name,
    creatorName: user.name,
  });

  const types = await issuesRepo.listIssueTypes(organization.id);
  const defaultType = types[0];
  const statuses = await issuesRepo.listDefaultStatuses(organization.id, db);
  const status = statuses[0];
  if (!status) {
    throw new AppError(500, 'ISSUE_SETUP_MISSING', 'This workspace has no workflow set up');
  }
  if (!STARTING_CATEGORIES.includes(status.category)) {
    throw fieldError(422, 'VALIDATION_FAILED', 'statusId', 'A new issue starts in Backlog or To Do');
  }

  const overrides = params.overrides ?? {};
  const assignee = overrides.assigneeId
    ? await resolveAssignee(ctx, project, overrides.assigneeId, null)
    : null;

  // Custom fields. Values stored on the template apply only to fields that exist for this project.
  const applicable = await customFieldsRepo.applicableTo(organization.id, project.id, db);
  const applicableIds = new Set(applicable.map((d) => d.id));
  const required = applicable.filter((d) => d.required);
  const missing = new Map<string, string>();
  let rootRaw: Record<string, unknown> = {};

  const planned: Planned[] = [];
  for (const { path, level, parentIndex, node } of flat) {
    const isRoot = parentIndex === null;

    const titleText = expandVariables(
      isRoot && overrides.title !== undefined ? overrides.title : node.title,
      values,
    ).trim();
    const title = issueTitleSchema.safeParse(titleText);
    if (!title.success) {
      throw fieldError(
        422,
        'VALIDATION_FAILED',
        `${path}title`,
        `The title “${titleText.slice(0, 40)}” is not valid once its variables are filled in: ${title.error.issues[0]!.message.toLowerCase()}`,
      );
    }

    const description = descriptionText(node.description, values);
    if (description !== null && description.length > MAX_TEMPLATE_TEXT) {
      throw fieldError(
        422,
        'VALIDATION_FAILED',
        `${path}description`,
        `The description is longer than ${MAX_TEMPLATE_TEXT} characters once its variables are filled in`,
      );
    }

    const type = node.typeId
      ? await issuesRepo.findIssueType(organization.id, node.typeId, db)
      : defaultType;
    if (!type) throw fieldError(422, 'VALIDATION_FAILED', `${path}typeId`, 'Choose a type');
    if (!isRoot && isEpicType(type)) {
      throw fieldError(
        422,
        'EPIC_CANNOT_HAVE_PARENT',
        `${path}typeId`,
        'An epic sits at the top level and cannot be a subtask',
      );
    }

    const labelIds = await resolveLabels(organization.id, node.labelIds);

    // Values: the template's, for fields that apply here; the caller's win on the first issue. A
    // subtask that has no value for a required field takes the first issue's value.
    const raw: Record<string, unknown> = {};
    for (const [fieldId, value] of Object.entries(node.customFields)) {
      if (applicableIds.has(fieldId)) raw[fieldId] = value;
    }
    if (isRoot) Object.assign(raw, overrides.customFields ?? {});
    else {
      for (const def of required) {
        if (rawIsEmpty(raw[def.id]) && !rawIsEmpty(rootRaw[def.id])) raw[def.id] = rootRaw[def.id];
      }
    }
    if (isRoot) rootRaw = raw;
    const prepared = await customFields.prepare(ctx, project.id, raw);
    const given = new Set(prepared.changes.filter((c) => c.value !== null).map((c) => c.def.id));
    for (const def of prepared.defs) {
      if (def.required && !given.has(def.id)) missing.set(def.id, def.name);
    }

    const dueDate =
      isRoot && overrides.dueDate !== undefined
        ? toDate(overrides.dueDate)
        : node.dueInDays !== null
          ? toDate(shiftDate(values.date, node.dueInDays))
          : null;

    planned.push({
      path,
      level,
      parentIndex,
      title: title.data,
      description,
      typeId: type.id,
      priority: node.priority,
      estimateHours: node.estimateHours,
      dueDate,
      labelIds,
      values: prepared,
    });
  }

  // Every missing required field at once, by name, so the form can mark them all.
  if (missing.size > 0) {
    const errors: Record<string, string[]> = {};
    for (const [id, name] of missing) errors[`customFields.${id}`] = [`${name} is required`];
    throw new AppError(
      422,
      'CUSTOM_FIELD_REQUIRED',
      `Fill in ${[...missing.values()].join(', ')} to use this template`,
      errors,
    );
  }

  // ----- Write: parents before children, one number each, all in one transaction.
  const outboxIds: string[] = [];
  const write = async (w: Db): Promise<CreatedIssueDto[]> => {
    const created: { id: string; key: string }[] = [];
    const out: CreatedIssueDto[] = [];
    for (const [index, plan] of planned.entries()) {
      const parent = plan.parentIndex === null ? null : created[plan.parentIndex]!;
      const number = await issuesRepo.nextIssueNumber(project.id, w);
      const row = await issuesRepo.createIssue(
        {
          organizationId: organization.id,
          projectId: project.id,
          number,
          typeId: plan.typeId,
          statusId: status.id,
          parentId: parent?.id ?? null,
          title: plan.title,
          description: plan.description,
          priority: plan.priority,
          assigneeId: index === 0 ? (assignee?.id ?? null) : null,
          reviewerId: null,
          reporterId: membership.id,
          startDate: null,
          dueDate: plan.dueDate,
          estimateHours: plan.estimateHours,
        },
        w,
      );
      await issuesRepo.replaceLabels(organization.id, row.id, plan.labelIds, w);
      await customFields.save(w, organization.id, row.id, plan.values);
      await workflowsRepo.insertHistory(
        {
          organizationId: organization.id,
          issueId: row.id,
          fromStatusId: null,
          toStatusId: status.id,
          actorId: user.id,
        },
        w,
      );
      const key = issueKey(project.key, number);
      await audit.record(w, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'issue.created',
        resourceType: 'issue',
        resourceId: row.id,
        metadata: {
          key,
          title: row.title,
          project: project.name,
          parent: parent?.id ?? null,
          template: template.id,
        },
      });
      if (index === 0 && assignee) {
        await audit.record(w, {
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
          ...(await notify.recordAssigned(w, {
            organizationId: organization.id,
            issueId: row.id,
            actorId: membership.id,
            fromId: null,
            toId: assignee.id,
          })),
        );
      }
      created.push({ id: row.id, key });
      out.push({
        id: row.id,
        key,
        title: row.title,
        parentKey: parent?.key ?? null,
        level: plan.level,
      });
    }
    return out;
  };

  const issues = tx ? await write(tx) : await prisma.$transaction((w) => write(w));
  if (!tx) await notify.relayEvents(outboxIds);

  return {
    rootKey: issues[0]!.key,
    keys: issues.map((i) => i.key),
    issues,
    outboxIds: tx ? outboxIds : [],
  };
}
