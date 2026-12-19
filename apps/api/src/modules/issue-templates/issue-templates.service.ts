import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type {
  IssueTemplateDto,
  IssueTemplateInput,
  IssueTemplateListQuery,
  IssueTemplateNodeDto,
  RichDoc,
  TemplateNodeInput,
} from '@work/shared';
import {
  MAX_TEMPLATES,
  isEpicType,
  parseCustomFieldValue,
  sanitizeRichText,
  scopeFor,
} from '@work/shared';
import { AppError, fieldError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import { findMember } from '../members/members.repository';
import * as projectsRepo from '../projects/projects.repository';
import * as repo from './issue-templates.repository';

export const templateNotFound = () =>
  new AppError(404, 'TEMPLATE_NOT_FOUND', 'Template not found');
const forbidden = (message = 'You do not have permission to do this') =>
  new AppError(403, 'FORBIDDEN', message);

const visibleProjects = (ctx: OrgContext) =>
  projectsRepo.visibleProjects(ctx.membership.role, ctx.membership.id);

const isAdmin = (ctx: OrgContext) => scopeFor(ctx.membership.role, 'templates.manage') === 'all';

// ---------- Reading ----------

const num = (d: Prisma.Decimal | null) => (d === null ? null : Number(d));

/** A stored document is cleaned again on the way out, like comments. */
export function readDoc(value: Prisma.JsonValue | null): RichDoc | null {
  if (value === null || value === undefined) return null;
  try {
    return sanitizeRichText(value).doc;
  } catch {
    return null;
  }
}

const readValues = (value: Prisma.JsonValue | null): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

function nodeDto(
  row: {
    titlePattern: string;
    description: Prisma.JsonValue | null;
    typeId: string | null;
    priority: IssueTemplateNodeDto['priority'];
    estimateHours: Prisma.Decimal | null;
    dueInDays: number | null;
    customValues: Prisma.JsonValue | null;
  },
  labelIds: string[],
  children: IssueTemplateNodeDto[],
): IssueTemplateNodeDto {
  return {
    title: row.titlePattern,
    description: readDoc(row.description),
    typeId: row.typeId,
    priority: row.priority,
    estimateHours: num(row.estimateHours),
    dueInDays: row.dueInDays,
    labelIds,
    customFields: readValues(row.customValues),
    children,
  };
}

/** The stored rows are flat; the screen and the writer both want the tree. */
export function buildTree(rows: repo.ItemRow[], parentId: string | null): IssueTemplateNodeDto[] {
  return rows
    .filter((r) => r.parentId === parentId)
    .sort((a, b) => a.position - b.position)
    .map((r) =>
      nodeDto(
        r,
        r.labels.map((l) => l.labelId),
        buildTree(rows, r.id),
      ),
    );
}

/**
 * Which of `ids` this person reaches as a manager: projects they own or manage, or belong to
 * (directly or through a team). Owners and admins reach everything they can see.
 */
async function reachable(ctx: OrgContext, projects: { id: string; ownerId: string | null; managerId: string | null }[]) {
  const via = await projectsRepo.belongingVia(
    ctx.organization.id,
    ctx.membership.id,
    projects.map((p) => p.id),
  );
  return new Set(
    projects
      .filter(
        (p) =>
          p.ownerId === ctx.membership.id || p.managerId === ctx.membership.id || via.has(p.id),
      )
      .map((p) => p.id),
  );
}

type Prepared = {
  /** Projects the caller can see among every project any of the rows links to. */
  visible: Set<string>;
  /** Projects the caller reaches as a manager. */
  reach: Set<string>;
};

async function prepareFor(ctx: OrgContext, rows: repo.TemplateRow[]): Promise<Prepared> {
  const ids = [...new Set(rows.flatMap((r) => r.projects.map((p) => p.projectId)))];
  const seen = await repo.projectsAmong(ctx.organization.id, ids, visibleProjects(ctx));
  return { visible: new Set(seen.map((p) => p.id)), reach: await reachable(ctx, seen) };
}

/** Whether this person may see the template at all. Private projects stay hidden. */
const isVisible = (row: repo.TemplateRow, p: Prepared) =>
  row.scope === 'organization' || row.projects.some((l) => p.visible.has(l.projectId));

function canManage(ctx: OrgContext, row: repo.TemplateRow, p: Prepared) {
  if (isAdmin(ctx)) return true;
  if (scopeFor(ctx.membership.role, 'templates.manage') !== 'project') return false;
  // A manager works on templates limited to projects, every one of which they reach.
  return (
    row.scope === 'projects' &&
    row.projects.length > 0 &&
    row.projects.every((l) => p.reach.has(l.projectId))
  );
}

/** The template's own issue with its subtasks below it, variables not filled in. */
export const treeOf = (row: repo.TemplateRow): IssueTemplateNodeDto =>
  nodeDto(
    row,
    row.labels.map((l) => l.labelId),
    buildTree(row.items, null),
  );

function toDto(ctx: OrgContext, row: repo.TemplateRow, p: Prepared): IssueTemplateDto {
  return {
    ...treeOf(row),
    id: row.id,
    name: row.name,
    scope: row.scope,
    projectIds: row.projects.map((l) => l.projectId).filter((id) => p.visible.has(id)),
    issueCount: 1 + row.items.length,
    canManage: canManage(ctx, row, p),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function list(ctx: OrgContext, query: IssueTemplateListQuery) {
  const rows = await repo.listLive(ctx.organization.id);
  const p = await prepareFor(ctx, rows);
  let shown = rows.filter((r) => isVisible(r, p));
  if (query.projectId) {
    const [project] = await repo.projectsAmong(ctx.organization.id, [query.projectId], visibleProjects(ctx));
    if (!project) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
    shown = shown.filter(
      (r) => r.scope === 'organization' || r.projects.some((l) => l.projectId === query.projectId),
    );
  }
  return { templates: shown.map((r) => toDto(ctx, r, p)) };
}

async function load(ctx: OrgContext, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw templateNotFound();
  const row = await repo.findLive(ctx.organization.id, id);
  if (!row) throw templateNotFound();
  const p = await prepareFor(ctx, [row]);
  if (!isVisible(row, p)) throw templateNotFound();
  return { row, p };
}

export async function get(ctx: OrgContext, id: string) {
  const { row, p } = await load(ctx, id);
  return toDto(ctx, row, p);
}

// ---------- Checking what a template points at ----------

type Walk = (node: TemplateNodeInput, path: string, level: number) => void;

function walk(root: TemplateNodeInput, visit: Walk, path = '', level = 1) {
  visit(root, path, level);
  root.children.forEach((child, i) =>
    walk(child, visit, `${path}children.${i}.`, level + 1),
  );
}

/** Checks types, labels, custom field values and projects. Returns the input with values cleaned. */
async function checkReferences(ctx: OrgContext, input: IssueTemplateInput) {
  const orgId = ctx.organization.id;
  const root = input as unknown as TemplateNodeInput;
  const nodes: { node: TemplateNodeInput; path: string; level: number }[] = [];
  walk(root, (node, path, level) => nodes.push({ node, path, level }));

  // Types: all must exist here, and only the top issue may be an epic.
  const typeIds = [...new Set(nodes.map((n) => n.node.typeId).filter((t): t is string => !!t))];
  const types = new Map((await repo.findTypes(orgId, typeIds)).map((t) => [t.id, t]));
  for (const { node, path, level } of nodes) {
    if (!node.typeId) continue;
    const type = types.get(node.typeId);
    if (!type) throw fieldError(422, 'VALIDATION_FAILED', `${path}typeId`, 'Choose a type');
    if (level > 1 && isEpicType(type)) {
      throw fieldError(
        422,
        'EPIC_CANNOT_HAVE_PARENT',
        `${path}typeId`,
        'An epic sits at the top level and cannot be a subtask',
      );
    }
  }

  // Labels.
  const labelIds = [...new Set(nodes.flatMap((n) => n.node.labelIds))];
  const labels = await repo.existingLabelIds(orgId, labelIds);
  for (const { node, path } of nodes) {
    if (node.labelIds.some((id) => !labels.has(id))) {
      throw fieldError(422, 'VALIDATION_FAILED', `${path}labelIds`, 'Choose labels from this workspace');
    }
  }

  // Custom fields: live fields of this workspace, each value valid for its type.
  const fieldIds = [...new Set(nodes.flatMap((n) => Object.keys(n.node.customFields)))];
  const defs = new Map((await repo.liveFields(orgId, fieldIds)).map((d) => [d.id, d]));
  for (const { node, path } of nodes) {
    const cleaned: Record<string, unknown> = {};
    for (const [fieldId, raw] of Object.entries(node.customFields)) {
      const key = `${path}customFields.${fieldId}`;
      const def = defs.get(fieldId);
      if (!def) throw fieldError(422, 'CUSTOM_FIELD_NOT_AVAILABLE', key, 'This field does not exist');
      const parsed = parseCustomFieldValue(def.type, raw, new Set(def.options.map((o) => o.id)));
      if (!parsed.ok) throw fieldError(422, 'VALIDATION_FAILED', key, parsed.message);
      if (parsed.value === null) continue;
      if (def.type === 'person' && !(await findMember(orgId, parsed.value as string))) {
        throw fieldError(422, 'VALIDATION_FAILED', key, 'Choose someone from this workspace');
      }
      cleaned[fieldId] = parsed.value;
    }
    node.customFields = cleaned;
  }
  return input;
}

/** Who may create, change or delete a template that has this scope and these projects. */
async function assertMayManage(
  ctx: OrgContext,
  scope: 'organization' | 'projects',
  projectIds: string[],
) {
  const role = scopeFor(ctx.membership.role, 'templates.manage');
  if (!role) throw forbidden();
  const found = await repo.projectsAmong(ctx.organization.id, projectIds, visibleProjects(ctx));
  // The same answer for a project that does not exist and one the caller cannot open.
  if (found.length !== projectIds.length) {
    throw fieldError(422, 'VALIDATION_FAILED', 'projectIds', 'Choose projects from this workspace');
  }
  if (role === 'all') return;
  if (scope === 'organization') {
    throw forbidden('Only owners and admins manage templates for the whole workspace');
  }
  const reach = await reachable(ctx, found);
  if (found.some((p) => !reach.has(p.id))) {
    throw forbidden('Managers manage templates for the projects they belong to');
  }
}

async function assertNameFree(ctx: OrgContext, name: string, exceptId: string | null) {
  if (await repo.findLiveByName(ctx.organization.id, name, exceptId)) {
    throw fieldError(409, 'TEMPLATE_NAME_TAKEN', 'name', 'A template with this name already exists');
  }
}

// ---------- Writing ----------

const json = (v: unknown) => (v === null || v === undefined ? undefined : (v as Prisma.InputJsonValue));
const hasValues = (v: Record<string, unknown>) => (Object.keys(v).length > 0 ? v : null);
/** A JSON column set to SQL NULL, so an edit can clear what an earlier save stored. */
const jsonOrNull = (v: unknown) =>
  v === null || v === undefined ? Prisma.DbNull : (v as Prisma.InputJsonValue);

async function writeItems(
  tx: Prisma.TransactionClient,
  organizationId: string,
  templateId: string,
  nodes: TemplateNodeInput[],
  parentId: string | null,
) {
  for (const [position, node] of nodes.entries()) {
    const id = randomUUID();
    await repo.createItem(
      {
        id,
        organizationId,
        templateId,
        parentId,
        position,
        titlePattern: node.title,
        description: json(node.description),
        typeId: node.typeId,
        priority: node.priority,
        estimateHours: node.estimateHours,
        dueInDays: node.dueInDays,
        customValues: json(hasValues(node.customFields)),
      },
      tx,
    );
    await repo.linkItemLabels(organizationId, id, node.labelIds, tx);
    await writeItems(tx, organizationId, templateId, node.children, id);
  }
}

async function writeChildren(
  tx: Prisma.TransactionClient,
  organizationId: string,
  templateId: string,
  input: IssueTemplateInput,
) {
  await repo.linkProjects(organizationId, templateId, input.projectIds, tx);
  await repo.linkLabels(organizationId, templateId, input.labelIds, tx);
  await writeItems(tx, organizationId, templateId, input.children as TemplateNodeInput[], null);
}

const columns = (input: IssueTemplateInput) => ({
  name: input.name,
  scope: input.scope,
  titlePattern: input.title,
  description: jsonOrNull(input.description),
  typeId: input.typeId,
  priority: input.priority,
  estimateHours: input.estimateHours,
  dueInDays: input.dueInDays,
  customValues: jsonOrNull(hasValues(input.customFields)),
});

const countItems = (input: IssueTemplateInput) => {
  let n = 1;
  for (const c of input.children) walk(c as TemplateNodeInput, () => n++);
  return n;
};

export async function create(ctx: OrgContext, body: IssueTemplateInput) {
  const { organization, user, membership } = ctx;
  await assertMayManage(ctx, body.scope, body.projectIds);
  if ((await repo.countLive(organization.id)) >= MAX_TEMPLATES) {
    throw new AppError(409, 'TEMPLATE_LIMIT', `A workspace can have up to ${MAX_TEMPLATES} templates`);
  }
  await assertNameFree(ctx, body.name, null);
  const input = await checkReferences(ctx, body);

  const id = await prisma.$transaction(async (tx) => {
    const { id: templateId } = await repo.createTemplate(
      {
        organizationId: organization.id,
        createdById: membership.id,
        ...columns(input),
      },
      tx,
    );
    await writeChildren(tx, organization.id, templateId, input);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'template.created',
      resourceType: 'issue_template',
      resourceId: templateId,
      metadata: { name: input.name, scope: input.scope, issues: countItems(input) },
    });
    return templateId;
  });
  return get(ctx, id);
}

export async function update(ctx: OrgContext, id: string, body: IssueTemplateInput) {
  const { organization, user } = ctx;
  const { row, p } = await load(ctx, id);
  // Both the template as it is and as it will be must be within the caller's reach.
  if (!canManage(ctx, row, p)) throw forbidden();
  await assertMayManage(ctx, body.scope, body.projectIds);
  await assertNameFree(ctx, body.name, row.id);
  const input = await checkReferences(ctx, body);

  await prisma.$transaction(async (tx) => {
    const { count } = await repo.updateTemplate(
      organization.id,
      row.id,
      columns(input),
      tx,
    );
    // Someone deleted it while this edit was running.
    if (count !== 1) throw templateNotFound();
    await repo.clearChildren(organization.id, row.id, tx);
    await writeChildren(tx, organization.id, row.id, input);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'template.updated',
      resourceType: 'issue_template',
      resourceId: row.id,
      metadata: { name: input.name, scope: input.scope, issues: countItems(input) },
    });
  });
  return get(ctx, row.id);
}

export async function remove(ctx: OrgContext, id: string) {
  const { organization, user } = ctx;
  const { row, p } = await load(ctx, id);
  if (!canManage(ctx, row, p)) throw forbidden();
  await prisma.$transaction(async (tx) => {
    const { count } = await repo.softDelete(organization.id, row.id, tx);
    if (count !== 1) throw templateNotFound();
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'template.deleted',
      resourceType: 'issue_template',
      resourceId: row.id,
      metadata: { name: row.name, issues: 1 + row.items.length },
    });
  });
}
