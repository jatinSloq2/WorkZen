import type { Prisma } from '@prisma/client';
import type {
  CreateProjectTemplateFromProjectInput,
  ProjectTemplateDto,
  ProjectTemplateInput,
  ProjectTemplateWarning,
} from '@work/shared';
import {
  MAX_MILESTONE_OFFSET_DAYS,
  MAX_PROJECT_TEMPLATES,
  can,
} from '@work/shared';
import { AppError, fieldError, isUniqueViolation } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as issueTemplates from '../issue-templates/issue-templates.service';
import * as projectsRepo from '../projects/projects.repository';
import { visibleTo as visibleProjectsTo } from '../projects/projects.service';
import * as repo from './project-templates.repository';

export const templateNotFound = () =>
  new AppError(404, 'PROJECT_TEMPLATE_NOT_FOUND', 'Project template not found');
const forbidden = () => new AppError(403, 'FORBIDDEN', 'You do not have permission to do this');
const nameTaken = () =>
  fieldError(
    409,
    'PROJECT_TEMPLATE_NAME_TAKEN',
    'name',
    'A project template with this name already exists',
  );

const DAY_MS = 86_400_000;
const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
const utc = (date: string) => new Date(`${date}T00:00:00.000Z`).getTime();

const mayManage = (ctx: OrgContext) => can(ctx.membership.role, 'project_templates.manage');

// ---------- Reading ----------

/**
 * What a template holds, with the parts that no longer exist turned into warnings. A deleted custom
 * field or issue template is never shown as part of the template and never fails a read.
 */
export async function toDto(ctx: OrgContext, row: repo.TemplateRow): Promise<ProjectTemplateDto> {
  const orgId = ctx.organization.id;
  const [fieldRows, issueRows] = await Promise.all([
    repo.fieldsByIds(
      orgId,
      row.fields.map((f) => f.fieldId),
    ),
    repo.issueTemplatesByIds(
      orgId,
      row.issueTemplates.map((t) => t.issueTemplateId),
    ),
  ]);
  const fieldById = new Map(fieldRows.map((f) => [f.id, f]));
  const issueById = new Map(issueRows.map((t) => [t.id, t]));
  const warnings: ProjectTemplateWarning[] = [];

  const fields: ProjectTemplateDto['fields'] = [];
  for (const link of row.fields) {
    const def = fieldById.get(link.fieldId);
    if (!def || def.deletedAt) {
      warnings.push({
        kind: 'field',
        id: link.fieldId,
        name: def?.name ?? null,
        reason: 'deleted',
        message: `The custom field “${def?.name ?? 'unknown'}” was deleted and is skipped`,
      });
    } else {
      fields.push({ id: def.id, name: def.name, type: def.type, required: def.required });
    }
  }

  const starters: ProjectTemplateDto['issueTemplates'] = [];
  for (const link of row.issueTemplates) {
    const t = issueById.get(link.issueTemplateId);
    // A name is shown only for a template of the whole workspace; one limited to projects may belong
    // to a private project this person cannot open.
    const shownName = t && t.scope === 'organization' ? t.name : null;
    if (!t || t.deletedAt) {
      warnings.push({
        kind: 'issue_template',
        id: link.issueTemplateId,
        name: shownName,
        reason: 'deleted',
        message: `The issue template “${shownName ?? 'unknown'}” was deleted and is skipped`,
      });
    } else if (t.scope !== 'organization') {
      warnings.push({
        kind: 'issue_template',
        id: t.id,
        name: null,
        reason: 'not_available',
        message: 'An issue template is now limited to certain projects and is skipped',
      });
    } else {
      starters.push({ id: t.id, name: t.name, issueCount: 1 + t._count.items });
    }
  }

  return {
    id: row.id,
    name: row.name,
    description: row.description,
    visibility: row.visibility,
    reviewRequired: row.reviewRequired,
    testingRequired: row.testingRequired,
    milestones: row.milestones.map((m) => ({
      name: m.name,
      description: m.description,
      dueOffsetDays: m.dueOffsetDays,
    })),
    fields,
    issueTemplates: starters,
    warnings,
    canManage: mayManage(ctx),
    createdBy: row.createdBy ? { id: row.createdBy.id, name: row.createdBy.user.name } : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function list(ctx: OrgContext) {
  const rows = await repo.listLive(ctx.organization.id);
  return { templates: await Promise.all(rows.map((r) => toDto(ctx, r))) };
}

/** One answer for a template that does not exist, is deleted, or belongs to another workspace. */
export async function load(ctx: OrgContext, id: string, db: Prisma.TransactionClient = prisma) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw templateNotFound();
  const row = await repo.findLive(ctx.organization.id, id, db);
  if (!row) throw templateNotFound();
  return row;
}

export async function get(ctx: OrgContext, id: string) {
  return toDto(ctx, await load(ctx, id));
}

// ---------- Checking what a template points at ----------

/**
 * The linked custom fields must be live fields of THIS workspace. The issue templates must be ones
 * the caller can see (their own service answers 404 for a template that is hidden, deleted or from
 * another workspace) and must be for the whole workspace: a new project is in no template's list of
 * projects yet, so a template limited to projects could never create anything for it.
 */
async function checkParts(ctx: OrgContext, fieldIds: string[], issueTemplateIds: string[]) {
  const live = await repo.liveFieldIds(ctx.organization.id, fieldIds);
  if (fieldIds.some((id) => !live.has(id))) {
    throw fieldError(
      422,
      'CUSTOM_FIELD_NOT_AVAILABLE',
      'fieldIds',
      'Choose custom fields from this workspace',
    );
  }
  for (const id of issueTemplateIds) {
    let scope: string;
    try {
      scope = (await issueTemplates.get(ctx, id)).scope;
    } catch (err) {
      if (err instanceof AppError && err.status === 404) {
        throw fieldError(
          422,
          'VALIDATION_FAILED',
          'issueTemplateIds',
          'Choose issue templates from this workspace',
        );
      }
      throw err;
    }
    if (scope !== 'organization') {
      throw fieldError(
        422,
        'PROJECT_TEMPLATE_ISSUE_TEMPLATE_SCOPE',
        'issueTemplateIds',
        'Starter work must come from an issue template for every project',
      );
    }
  }
}

async function assertRoom(ctx: OrgContext) {
  if ((await repo.countLive(ctx.organization.id)) >= MAX_PROJECT_TEMPLATES) {
    throw new AppError(
      409,
      'PROJECT_TEMPLATE_LIMIT',
      `A workspace can have at most ${MAX_PROJECT_TEMPLATES} project templates`,
    );
  }
}

// ---------- Writing ----------

type Source = 'scratch' | 'project';

async function insert(
  ctx: OrgContext,
  input: {
    name: string;
    description: string | null;
    visibility: 'public' | 'private';
    reviewRequired: boolean;
    testingRequired: boolean;
  } & repo.PartsInput,
  source: Source,
) {
  const { organization, membership, user } = ctx;
  try {
    return await prisma.$transaction(async (tx) => {
      const { id } = await repo.createTemplate(
        {
          organizationId: organization.id,
          name: input.name,
          description: input.description,
          visibility: input.visibility,
          reviewRequired: input.reviewRequired,
          testingRequired: input.testingRequired,
          createdById: membership.id,
        },
        tx,
      );
      await repo.writeParts(organization.id, id, input, tx);
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'project_template.created',
        resourceType: 'project_template',
        resourceId: id,
        metadata: {
          name: input.name,
          source,
          visibility: input.visibility,
          milestones: input.milestones.length,
          fields: input.fieldIds.length,
          issueTemplates: input.issueTemplateIds.length,
        },
      });
      return id;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw nameTaken();
    throw err;
  }
}

export async function create(ctx: OrgContext, input: ProjectTemplateInput) {
  if (!mayManage(ctx)) throw forbidden();
  await assertRoom(ctx);
  await checkParts(ctx, input.fieldIds, input.issueTemplateIds);
  const id = await insert(ctx, { ...input, description: input.description ?? null }, 'scratch');
  return get(ctx, id);
}

/**
 * Copies what a project has that a template can hold: its visibility, its review and testing
 * switches, its milestones (as day offsets from its start date, or from the day it was created when
 * it has none) and its linked custom fields. It copies no issue, member, team, comment, owner,
 * description, status or date. Someone who cannot open a private project gets a 404, as everywhere.
 */
export async function createFromProject(
  ctx: OrgContext,
  input: CreateProjectTemplateFromProjectInput,
) {
  if (!mayManage(ctx)) throw forbidden();
  const orgId = ctx.organization.id;
  const project = await projectsRepo.findVisible(orgId, input.projectId, visibleProjectsTo(ctx));
  if (!project) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  await assertRoom(ctx);

  const base = project.startDate ? dateOnly(project.startDate) : dateOnly(project.createdAt);
  const rows = await projectsRepo.listMilestones(orgId, project.id);
  const clamp = (n: number) => Math.max(-MAX_MILESTONE_OFFSET_DAYS, Math.min(MAX_MILESTONE_OFFSET_DAYS, n));
  const milestones = rows
    .map((m) => ({
      name: m.name,
      description: m.description,
      dueDate: m.dueDate ? dateOnly(m.dueDate) : null,
      createdAt: m.createdAt.getTime(),
    }))
    // Dated ones soonest first, then the undated ones in the order they were added.
    .sort((a, b) => {
      if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
      if (a.dueDate && !b.dueDate) return -1;
      if (!a.dueDate && b.dueDate) return 1;
      return a.createdAt - b.createdAt;
    })
    .map((m) => ({
      name: m.name,
      description: m.description,
      dueOffsetDays: m.dueDate ? clamp(Math.round((utc(m.dueDate) - utc(base)) / DAY_MS)) : null,
    }));
  const fieldIds = await repo.linkedFieldIds(orgId, project.id);
  await checkParts(ctx, fieldIds, input.issueTemplateIds);

  const id = await insert(
    ctx,
    {
      name: input.name,
      description: input.description ?? null,
      visibility: project.visibility,
      reviewRequired: project.reviewRequired,
      testingRequired: project.testingRequired,
      milestones,
      fieldIds,
      issueTemplateIds: input.issueTemplateIds,
    },
    'project',
  );
  return get(ctx, id);
}

export async function update(ctx: OrgContext, id: string, input: ProjectTemplateInput) {
  if (!mayManage(ctx)) throw forbidden();
  const row = await load(ctx, id);
  await checkParts(ctx, input.fieldIds, input.issueTemplateIds);
  const { organization, user } = ctx;
  try {
    await prisma.$transaction(async (tx) => {
      const changed = await repo.updateTemplate(
        organization.id,
        row.id,
        {
          name: input.name,
          description: input.description ?? null,
          visibility: input.visibility,
          reviewRequired: input.reviewRequired,
          testingRequired: input.testingRequired,
        },
        tx,
      );
      // Deleted by someone else a moment ago: the same answer as a template that never existed.
      if (changed.count === 0) throw templateNotFound();
      await repo.clearParts(organization.id, row.id, tx);
      await repo.writeParts(organization.id, row.id, { ...input }, tx);
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'project_template.updated',
        resourceType: 'project_template',
        resourceId: row.id,
        metadata: {
          name: input.name,
          milestones: input.milestones.length,
          fields: input.fieldIds.length,
          issueTemplates: input.issueTemplateIds.length,
        },
      });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw nameTaken();
    throw err;
  }
  return get(ctx, row.id);
}

/** Soft delete. Projects already made from it are not touched. */
export async function remove(ctx: OrgContext, id: string) {
  if (!mayManage(ctx)) throw forbidden();
  const row = await load(ctx, id);
  const { organization, user } = ctx;
  await prisma.$transaction(async (tx) => {
    const changed = await repo.softDelete(organization.id, row.id, tx);
    if (changed.count === 0) throw templateNotFound();
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'project_template.deleted',
      resourceType: 'project_template',
      resourceId: row.id,
      metadata: { name: row.name },
    });
  });
}
