import type { Prisma } from '@prisma/client';
import type {
  CreateCustomFieldInput,
  CustomFieldDto,
  CustomFieldListQuery,
  CustomFieldValue,
  CustomFieldValuesInput,
  IssueCustomValueDto,
  UpdateCustomFieldInput,
} from '@work/shared';
import {
  MAX_CUSTOM_FIELDS,
  MAX_CUSTOM_FILTERS,
  can,
  isSelectType,
  parseCustomFieldValue,
} from '@work/shared';
import { AppError, fieldError, isUniqueViolation } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import { findMember } from '../members/members.repository';
import * as projectsRepo from '../projects/projects.repository';
import * as repo from './custom-fields.repository';

type Db = Prisma.TransactionClient;
type Def = repo.DefinitionRow;

const notFound = () => new AppError(404, 'CUSTOM_FIELD_NOT_FOUND', 'Custom field not found');
const isAdmin = (ctx: OrgContext) => can(ctx.membership.role, 'custom_fields.manage');
const visibleProjects = (ctx: OrgContext) =>
  projectsRepo.visibleProjects(ctx.membership.role, ctx.membership.id);

// ---------- DTOs and reads ----------

function toDto(row: Def, visibleIds: Set<string> | null, admin: boolean): CustomFieldDto {
  const all = row.projects.map((p) => p.projectId);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    type: row.type,
    scope: row.scope,
    required: row.required,
    position: row.position,
    options: row.options.map((o) => ({ id: o.id, label: o.label })),
    // A private project's id is not shown to someone who cannot see that project.
    projectIds: visibleIds ? all.filter((id) => visibleIds.has(id)) : all,
    deleted: row.deletedAt !== null,
    valueCount: admin ? row._count.values : null,
  };
}

async function toDtos(ctx: OrgContext, rows: Def[]) {
  const admin = isAdmin(ctx);
  if (admin) return rows.map((r) => toDto(r, null, true));
  const ids = [...new Set(rows.flatMap((r) => r.projects.map((p) => p.projectId)))];
  const visible = await repo.visibleProjectIds(ctx.organization.id, ids, visibleProjects(ctx));
  return rows
    .filter((r) => r.scope === 'organization' || r.projects.some((p) => visible.has(p.projectId)))
    .map((r) => toDto(r, visible, false));
}

export async function list(ctx: OrgContext, query: CustomFieldListQuery) {
  const { organization } = ctx;
  if (query.state === 'deleted') {
    if (!isAdmin(ctx))
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to do this');
    return { fields: await toDtos(ctx, await repo.listDefinitions(organization.id, true)) };
  }
  if (query.projectId) {
    const project = await projectsRepo.findVisible(
      organization.id,
      query.projectId,
      visibleProjects(ctx),
    );
    if (!project) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
    return { fields: await toDtos(ctx, await repo.applicableTo(organization.id, project.id)) };
  }
  return { fields: await toDtos(ctx, await repo.listDefinitions(organization.id, false)) };
}

export const listForProject = (ctx: OrgContext, projectId: string) =>
  list(ctx, { projectId, state: 'active' });

// ---------- Definitions ----------

async function assertProjects(organizationId: string, ids: string[]) {
  const found = await repo.existingProjectIds(organizationId, ids);
  if (found.length !== ids.length) {
    throw fieldError(422, 'VALIDATION_FAILED', 'projectIds', 'Choose projects from this workspace');
  }
}

async function assertNameFree(organizationId: string, name: string, exceptId: string | null) {
  if (await repo.findLiveByName(organizationId, name, exceptId)) {
    throw fieldError(
      409,
      'CUSTOM_FIELD_NAME_TAKEN',
      'name',
      'A field with this name already exists',
    );
  }
}

export async function create(ctx: OrgContext, input: CreateCustomFieldInput) {
  const { organization, user } = ctx;
  if ((await repo.countLive(organization.id)) >= MAX_CUSTOM_FIELDS) {
    throw new AppError(
      409,
      'CUSTOM_FIELD_LIMIT',
      `A workspace can have up to ${MAX_CUSTOM_FIELDS} fields`,
    );
  }
  await assertNameFree(organization.id, input.name, null);
  const projectIds = input.scope === 'projects' ? input.projectIds : [];
  if (projectIds.length > 0) await assertProjects(organization.id, projectIds);

  try {
    const id = await prisma.$transaction(async (tx) => {
      const field = await tx.customFieldDefinition.create({
        data: {
          organizationId: organization.id,
          name: input.name,
          description: input.description ?? null,
          type: input.type,
          scope: input.scope,
          required: input.required,
          position: await repo.nextPosition(organization.id, tx),
        },
      });
      if (input.options.length > 0) {
        await tx.customFieldOption.createMany({
          data: input.options.map((label, position) => ({
            organizationId: organization.id,
            fieldId: field.id,
            label,
            position,
          })),
        });
      }
      if (projectIds.length > 0) {
        await tx.customFieldProject.createMany({
          data: projectIds.map((projectId) => ({
            organizationId: organization.id,
            fieldId: field.id,
            projectId,
          })),
        });
      }
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'custom_field.created',
        resourceType: 'custom_field',
        resourceId: field.id,
        metadata: {
          name: field.name,
          type: field.type,
          scope: field.scope,
          required: field.required,
        },
      });
      return field.id;
    });
    return toDto((await repo.findDefinition(organization.id, id))!, null, true);
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw fieldError(
        409,
        'CUSTOM_FIELD_NAME_TAKEN',
        'options',
        'Each option needs a different label',
      );
    }
    throw err;
  }
}

async function loadLive(ctx: OrgContext, fieldId: string) {
  const row = await repo.findDefinition(ctx.organization.id, fieldId);
  if (!row || row.deletedAt) throw notFound();
  return row;
}

export async function update(ctx: OrgContext, fieldId: string, input: UpdateCustomFieldInput) {
  const { organization, user } = ctx;
  const row = await loadLive(ctx, fieldId);
  const changes: string[] = [];

  if (input.options !== undefined && !isSelectType(row.type)) {
    throw fieldError(422, 'VALIDATION_FAILED', 'options', 'Only select fields have options');
  }
  if (input.required && row.type === 'checkbox') {
    throw fieldError(
      422,
      'VALIDATION_FAILED',
      'required',
      'A checkbox is always filled in, so it cannot be required',
    );
  }
  if (input.name !== undefined && input.name !== row.name) {
    await assertNameFree(organization.id, input.name, row.id);
  }

  const scope = input.scope ?? row.scope;
  const projectIds = input.projectIds ?? row.projects.map((p) => p.projectId);
  const projectsChanged = input.scope !== undefined || input.projectIds !== undefined;
  if (scope === 'projects' && projectIds.length === 0) {
    throw fieldError(422, 'VALIDATION_FAILED', 'projectIds', 'Choose at least one project');
  }
  if (projectsChanged && scope === 'projects') await assertProjects(organization.id, projectIds);

  const known = new Set(row.options.map((o) => o.id));
  if (input.options) {
    if (input.options.length === 0) {
      throw fieldError(422, 'VALIDATION_FAILED', 'options', 'Add at least one option');
    }
    if (input.options.some((o) => o.id !== undefined && !known.has(o.id))) {
      throw fieldError(422, 'VALIDATION_FAILED', 'options', 'Choose options of this field');
    }
  }

  const data: Prisma.CustomFieldDefinitionUncheckedUpdateInput = {};
  if (input.name !== undefined && input.name !== row.name) {
    data.name = input.name;
    changes.push('name');
  }
  if (input.description !== undefined && input.description !== row.description) {
    data.description = input.description;
    changes.push('description');
  }
  if (input.required !== undefined && input.required !== row.required) {
    data.required = input.required;
    changes.push('required');
  }
  if (input.scope !== undefined && input.scope !== row.scope) {
    data.scope = input.scope;
    changes.push('scope');
  }
  if (projectsChanged) {
    const before = row.projects
      .map((p) => p.projectId)
      .sort()
      .join(',');
    const after = (scope === 'projects' ? projectIds : []).slice().sort().join(',');
    if (before !== after) changes.push('projects');
  }
  if (input.options) changes.push('options');

  if (changes.length > 0) {
    try {
      await prisma.$transaction(async (tx) => {
        await tx.customFieldDefinition.update({ where: { id: row.id }, data });
        if (projectsChanged) await replaceProjects(tx, organization.id, row.id, scope, projectIds);
        if (input.options) await replaceOptions(tx, organization.id, row.id, input.options);
        await audit.record(tx, {
          organizationId: organization.id,
          actorId: user.id,
          action: 'custom_field.updated',
          resourceType: 'custom_field',
          resourceId: row.id,
          metadata: { name: input.name ?? row.name, fields: changes },
        });
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw fieldError(
          409,
          'CUSTOM_FIELD_OPTION_TAKEN',
          'options',
          'Each option needs a different label',
        );
      }
      throw err;
    }
  }
  return toDto((await repo.findDefinition(organization.id, row.id))!, null, true);
}

async function replaceProjects(
  tx: Db,
  organizationId: string,
  fieldId: string,
  scope: 'organization' | 'projects',
  projectIds: string[],
) {
  await tx.customFieldProject.deleteMany({ where: { fieldId } });
  if (scope === 'projects') {
    await tx.customFieldProject.createMany({
      data: projectIds.map((projectId) => ({ organizationId, fieldId, projectId })),
    });
  }
}

/** Keeps the options that are sent with an id, renames and reorders them, adds the new ones. */
async function replaceOptions(
  tx: Db,
  organizationId: string,
  fieldId: string,
  options: { id?: string; label: string }[],
) {
  const keep = options.flatMap((o) => (o.id ? [o.id] : []));
  // Removing an option removes the values that chose it (the database cascades).
  await tx.customFieldOption.deleteMany({ where: { fieldId, id: { notIn: keep } } });
  for (const [position, option] of options.entries()) {
    if (option.id) {
      await tx.customFieldOption.update({
        where: { id: option.id },
        data: { label: option.label, position },
      });
    } else {
      await tx.customFieldOption.create({
        data: { organizationId, fieldId, label: option.label, position },
      });
    }
  }
}

/** Hides the field. Its values stay in the database until an admin purges it. */
export async function remove(ctx: OrgContext, fieldId: string) {
  const { organization, user } = ctx;
  const row = await loadLive(ctx, fieldId);
  await prisma.$transaction(async (tx) => {
    await tx.customFieldDefinition.update({
      where: { id: row.id },
      data: { deletedAt: new Date() },
    });
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'custom_field.deleted',
      resourceType: 'custom_field',
      resourceId: row.id,
      metadata: { name: row.name, values: row._count.values },
    });
  });
}

/** Deletes a hidden field for good, with every value it holds. */
export async function purge(ctx: OrgContext, fieldId: string) {
  const { organization, user } = ctx;
  const row = await repo.findDefinition(organization.id, fieldId);
  if (!row) throw notFound();
  if (!row.deletedAt) {
    throw new AppError(409, 'CUSTOM_FIELD_NOT_DELETED', 'Delete the field first, then purge it');
  }
  await prisma.$transaction(async (tx) => {
    await tx.customFieldDefinition.deleteMany({
      where: { id: row.id, organizationId: organization.id },
    });
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'custom_field.purged',
      resourceType: 'custom_field',
      resourceId: row.id,
      metadata: { name: row.name, values: row._count.values },
    });
  });
}

// ---------- Values on issues (used by the issues module) ----------

export type PreparedValues = {
  /** The live fields that apply to the issue's project. */
  defs: Def[];
  /** The values the caller sent, checked and cleaned. null clears a field. */
  changes: { def: Def; value: CustomFieldValue | null }[];
};

const keyOf = (id: string) => `customFields.${id}`;

/**
 * Checks the values sent for an issue in `projectId`: each field must apply to the project, and
 * each value must fit the field's type (a select value must be one of its options, a person must
 * belong to the workspace). Throws a 422 that names the field; writes nothing.
 */
export async function prepare(
  ctx: OrgContext,
  projectId: string,
  raw: CustomFieldValuesInput,
): Promise<PreparedValues> {
  const defs = await repo.applicableTo(ctx.organization.id, projectId);
  const changes: PreparedValues['changes'] = [];
  for (const [fieldId, rawValue] of Object.entries(raw ?? {})) {
    const def = defs.find((d) => d.id === fieldId);
    if (!def) {
      throw new AppError(
        422,
        'CUSTOM_FIELD_NOT_AVAILABLE',
        'A field does not apply to this project',
        {
          [keyOf(fieldId)]: ['This field does not apply to this project'],
        },
      );
    }
    const parsed = parseCustomFieldValue(def.type, rawValue, new Set(def.options.map((o) => o.id)));
    if (!parsed.ok) throw fieldError(422, 'VALIDATION_FAILED', keyOf(def.id), parsed.message);
    if (def.type === 'person' && parsed.value !== null) {
      const member = await findMember(ctx.organization.id, parsed.value as string);
      if (!member) {
        throw fieldError(
          422,
          'VALIDATION_FAILED',
          keyOf(def.id),
          'Choose someone from this workspace',
        );
      }
    }
    changes.push({ def, value: parsed.value });
  }
  return { defs, changes };
}

function requiredError(missing: Def[], before: string) {
  const errors: Record<string, string[]> = {};
  for (const d of missing) errors[keyOf(d.id)] = [`${d.name} is required`];
  return new AppError(
    422,
    'CUSTOM_FIELD_REQUIRED',
    `Fill in ${missing.map((d) => d.name).join(', ')} ${before}`,
    errors,
  );
}

/** On create: every required field that applies must end up with a value. */
export function assertRequiredOnCreate(prepared: PreparedValues) {
  const given = new Set(prepared.changes.filter((c) => c.value !== null).map((c) => c.def.id));
  const missing = prepared.defs.filter((d) => d.required && !given.has(d.id));
  if (missing.length > 0) throw requiredError(missing, 'first');
}

/** On update: a required field may be changed but not emptied. */
export function assertNotCleared(prepared: PreparedValues) {
  const cleared = prepared.changes.filter((c) => c.value === null && c.def.required);
  if (cleared.length > 0)
    throw requiredError(
      cleared.map((c) => c.def),
      'cannot be empty',
    );
}

/** On transition: every required field that applies must already hold a value. */
export async function assertFilledForTransition(
  ctx: OrgContext,
  projectId: string,
  issueId: string,
) {
  const defs = (await repo.applicableTo(ctx.organization.id, projectId)).filter((d) => d.required);
  if (defs.length === 0) return;
  const filled = await repo.filledFieldIds(ctx.organization.id, issueId);
  const missing = defs.filter((d) => !filled.has(d.id));
  if (missing.length > 0) throw requiredError(missing, 'before changing the status');
}

type Columns = {
  textValue: string | null;
  numberValue: number | null;
  dateValue: Date | null;
  boolValue: boolean | null;
  memberValueId: string | null;
};

function columnsFor(def: Def, value: CustomFieldValue): Columns {
  const empty: Columns = {
    textValue: null,
    numberValue: null,
    dateValue: null,
    boolValue: null,
    memberValueId: null,
  };
  switch (def.type) {
    case 'text':
    case 'link':
      return { ...empty, textValue: value as string };
    case 'number':
      return { ...empty, numberValue: value as number };
    case 'date':
      return { ...empty, dateValue: new Date(`${value as string}T00:00:00.000Z`) };
    case 'checkbox':
      return { ...empty, boolValue: value as boolean };
    case 'person':
      return { ...empty, memberValueId: value as string };
    default:
      return empty;
  }
}

/** Writes the prepared values inside the caller's transaction. One row per issue and field. */
export async function save(tx: Db, organizationId: string, issueId: string, p: PreparedValues) {
  for (const { def, value } of p.changes) {
    if (value === null) {
      await tx.customFieldValue.deleteMany({ where: { issueId, fieldId: def.id } });
      continue;
    }
    const columns = columnsFor(def, value);
    const existing = await repo.findValue(issueId, def.id, tx);
    const valueId = existing
      ? (await tx.customFieldValue.update({ where: { id: existing.id }, data: columns })).id
      : (
          await tx.customFieldValue.create({
            data: {
              organizationId,
              issueId,
              fieldId: def.id,
              ...columns,
            },
          })
        ).id;
    if (isSelectType(def.type)) {
      await tx.customFieldValueOption.deleteMany({ where: { valueId } });
      const optionIds = Array.isArray(value) ? value : [value as string];
      await tx.customFieldValueOption.createMany({
        data: optionIds.map((optionId) => ({ organizationId, valueId, optionId })),
      });
    }
  }
}

/** Copies the values of one issue onto another inside a transaction (clone). */
export async function copyValues(
  tx: Db,
  organizationId: string,
  fromIssueId: string,
  toIssueId: string,
) {
  const rows = await tx.customFieldValue.findMany({
    where: { organizationId, issueId: fromIssueId, field: { deletedAt: null } },
    include: { options: { select: { optionId: true } } },
  });
  for (const row of rows) {
    const copy = await tx.customFieldValue.create({
      data: {
        organizationId,
        issueId: toIssueId,
        fieldId: row.fieldId,
        textValue: row.textValue,
        numberValue: row.numberValue,
        dateValue: row.dateValue,
        boolValue: row.boolValue,
        memberValueId: row.memberValueId,
      },
    });
    if (row.options.length > 0) {
      await tx.customFieldValueOption.createMany({
        data: row.options.map((o) => ({ organizationId, valueId: copy.id, optionId: o.optionId })),
      });
    }
  }
}

// ---------- Reading values ----------

function present(row: repo.ValueRow): IssueCustomValueDto | null {
  switch (row.field.type) {
    case 'text':
    case 'link':
      return row.textValue === null ? null : { value: row.textValue, label: row.textValue };
    case 'number': {
      if (row.numberValue === null) return null;
      const n = row.numberValue.toNumber();
      return { value: n, label: String(n) };
    }
    case 'date': {
      if (row.dateValue === null) return null;
      const d = row.dateValue.toISOString().slice(0, 10);
      return { value: d, label: d };
    }
    case 'checkbox':
      return row.boolValue === null
        ? null
        : { value: row.boolValue, label: row.boolValue ? 'Yes' : 'No' };
    case 'person':
      return row.memberValueId === null || !row.member
        ? null
        : { value: row.memberValueId, label: row.member.user.name };
    case 'single_select':
    case 'multi_select': {
      const chosen = row.options.map((o) => o.option).sort((a, b) => a.position - b.position);
      if (chosen.length === 0) return null;
      const label = chosen.map((o) => o.label).join(', ');
      return row.field.type === 'single_select'
        ? { value: chosen[0]!.id, label }
        : { value: chosen.map((o) => o.id), label };
    }
  }
}

/**
 * The non-empty values of each issue, by field id. A value only shows for a field that is still
 * live and still applies to the issue's project, so moving an issue or narrowing a field hides
 * its old values without deleting them.
 */
export async function valuesFor(
  organizationId: string,
  issues: { id: string; projectId: string }[],
) {
  const projectOf = new Map(issues.map((i) => [i.id, i.projectId]));
  const rows = await repo.valuesForIssues(organizationId, [...projectOf.keys()]);
  const result = new Map<string, Record<string, IssueCustomValueDto>>();
  for (const row of rows) {
    const projectId = projectOf.get(row.issueId);
    const applies =
      row.field.scope === 'organization' ||
      row.field.projects.some((p) => p.projectId === projectId);
    if (!applies) continue;
    const shown = present(row);
    if (!shown) continue;
    const bucket = result.get(row.issueId) ?? {};
    bucket[row.fieldId] = shown;
    result.set(row.issueId, bucket);
  }
  return result;
}

// ---------- Filters ----------

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Turns `cf=<fieldId>:<value>` parameters into issue filters. See customFilter() in shared. */
export async function filtersFor(
  organizationId: string,
  cf: string[],
): Promise<Prisma.IssueWhereInput[]> {
  if (cf.length === 0) return [];
  if (cf.length > MAX_CUSTOM_FILTERS) {
    throw fieldError(
      422,
      'VALIDATION_FAILED',
      'cf',
      `Use at most ${MAX_CUSTOM_FILTERS} field filters`,
    );
  }
  const defs = new Map((await repo.listDefinitions(organizationId, false)).map((d) => [d.id, d]));
  const bad = (message: string) => fieldError(422, 'VALIDATION_FAILED', 'cf', message);

  return cf.map((entry) => {
    const at = entry.indexOf(':');
    const def = defs.get(at < 0 ? entry : entry.slice(0, at));
    if (!def || at < 0) throw bad('Filter by a field of this workspace');
    const rest = entry.slice(at + 1);
    if (rest === '') throw bad(`Enter a value to filter ${def.name} by`);
    const fieldId = def.id;
    const has = (where: Prisma.CustomFieldValueWhereInput): Prisma.IssueWhereInput => ({
      customValues: { some: { organizationId, fieldId, ...where } },
    });

    switch (def.type) {
      case 'text':
      case 'link':
        return has({ textValue: { contains: rest } });
      case 'number':
      case 'date': {
        const m = /^(gte|lte|eq):(.*)$/.exec(rest);
        const op = m ? m[1]! : 'eq';
        const text = m ? m[2]! : rest;
        let value: number | Date;
        if (def.type === 'number') {
          value = Number(text);
          if (text.trim() === '' || !Number.isFinite(value))
            throw bad(`${def.name} needs a number`);
        } else {
          if (!DATE.test(text) || Number.isNaN(Date.parse(text))) {
            throw bad(`${def.name} needs a date as YYYY-MM-DD`);
          }
          value = new Date(`${text}T00:00:00.000Z`);
        }
        const cmp =
          op === 'gte' ? { gte: value } : op === 'lte' ? { lte: value } : { equals: value };
        return has(
          def.type === 'number' ? { numberValue: cmp as never } : { dateValue: cmp as never },
        );
      }
      case 'checkbox': {
        if (rest !== 'true' && rest !== 'false') throw bad(`${def.name} is yes or no`);
        return rest === 'true'
          ? has({ boolValue: true })
          : { NOT: { customValues: { some: { organizationId, fieldId, boolValue: true } } } };
      }
      case 'person':
        if (rest === 'none') {
          return {
            NOT: {
              customValues: { some: { organizationId, fieldId, memberValueId: { not: null } } },
            },
          };
        }
        return has({ memberValueId: rest });
      case 'single_select':
      case 'multi_select': {
        const ids = rest.split(',').filter(Boolean).slice(0, 20);
        const valid = new Set(def.options.map((o) => o.id));
        if (ids.length === 0 || ids.some((id) => !valid.has(id))) {
          throw bad(`Choose options of ${def.name}`);
        }
        return has({ options: { some: { optionId: { in: ids } } } });
      }
    }
  });
}
