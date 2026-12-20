import {
  IMPORT_MAX_EXISTING_PARENTS,
  can,
  collectLookups,
  fold,
  isEpicType,
  parseIssueKey,
  type ImportMapping,
  type ImportOptions,
  type ImportRefs,
  type RefMember,
  type RefParent,
} from '@work/shared';
import { AppError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as customFieldsRepo from '../custom-fields/custom-fields.repository';
import * as issuesRepo from '../issues/issues.repository';
import { visibleTo } from '../issues/issues.service';
import * as workflowsRepo from '../workflows/workflows.repository';

/**
 * Phase 12B-2a. Gathers what the dry run needs to know about the workspace, in a fixed number of
 * queries however many rows the file has: types, statuses and moves, the project's custom
 * fields, the people named by email, the labels named, and the issues named as parents. Every
 * query is scoped by the organization, so a row can never resolve to anything of another tenant.
 * It reads and writes nothing else: no label, member or field is created here.
 */

const CHUNK = 500;
const chunks = <T>(items: T[], size = CHUNK): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

type ProjectBrief = {
  id: string;
  visibility: string;
  ownerId: string | null;
  managerId: string | null;
  reviewRequired: boolean;
  testingRequired: boolean;
  allowDoneWithOpenChildren: boolean;
};

export async function gatherRefs(
  ctx: OrgContext,
  project: ProjectBrief,
  rows: string[][],
  mapping: ImportMapping,
  options: ImportOptions,
): Promise<ImportRefs> {
  const organizationId = ctx.organization.id;

  const [typeRows, statusRows, defs, labelCount] = await Promise.all([
    issuesRepo.listIssueTypes(organizationId),
    issuesRepo.listDefaultStatuses(organizationId),
    customFieldsRepo.applicableTo(organizationId, project.id),
    prisma.label.count({ where: { organizationId } }),
  ]);
  const workflowId = statusRows[0]?.workflowId ?? null;
  const transitions = workflowId ? await workflowsRepo.listTransitions(organizationId, workflowId) : [];

  const defByName = new Map(defs.map((d) => [fold(d.name), d]));
  const personColumns = (mapping.customFields ?? [])
    .filter((f) => defByName.get(fold(f.name))?.type === 'person')
    .map((f) => f.column);
  const lookups = collectLookups(rows, mapping, options, personColumns);

  const [members, labels, existingParents] = await Promise.all([
    findMembers(ctx, project, lookups.emails),
    findLabels(organizationId, lookups.labelNames),
    options.existingParents
      ? findExistingParents(ctx, lookups.parentKeys)
      : Promise.resolve(new Map<string, RefParent>()),
  ]);

  return {
    project: {
      id: project.id,
      reviewRequired: project.reviewRequired,
      testingRequired: project.testingRequired,
      allowDoneWithOpenChildren: project.allowDoneWithOpenChildren,
    },
    types: typeRows.map((t) => ({ id: t.id, name: t.name, isEpic: isEpicType(t) })),
    statuses: statusRows.map((s) => ({
      id: s.id,
      name: s.name,
      category: s.category,
      position: s.position,
    })),
    transitions,
    members,
    labels,
    labelCount,
    customFields: defs.map((d) => ({
      id: d.id,
      name: d.name,
      type: d.type,
      required: d.required,
      options: d.options.map((o) => ({ id: o.id, label: o.label })),
    })),
    existingParents,
    caller: {
      canCreateLabels: can(ctx.membership.role, 'labels.manage'),
      seesPeople: can(ctx.membership.role, 'members.manage'),
    },
  };
}

/** People by email, with whether their role may do the work and whether they can open the project. */
async function findMembers(ctx: OrgContext, project: ProjectBrief, emails: string[]) {
  const organizationId = ctx.organization.id;
  const found: { id: string; role: string; name: string; email: string }[] = [];
  for (const part of chunks(emails)) {
    const rows = await prisma.organizationMember.findMany({
      where: { organizationId, user: { email: { in: part } } },
      select: { id: true, role: true, user: { select: { name: true, email: true } } },
    });
    for (const r of rows) {
      found.push({ id: r.id, role: r.role, name: r.user.name, email: r.user.email });
    }
  }

  // Who can open the project: the same rule as `visibleProjects`, for many people at once.
  const sees = new Set<string>();
  if (project.visibility === 'public') {
    for (const m of found) sees.add(m.id);
  } else {
    const others = found.filter((m) => m.role !== 'owner' && m.role !== 'admin');
    for (const m of found) {
      if (m.role === 'owner' || m.role === 'admin') sees.add(m.id);
      else if (m.id === project.ownerId || m.id === project.managerId) sees.add(m.id);
    }
    for (const part of chunks(others.map((m) => m.id))) {
      const [direct, viaTeam] = await Promise.all([
        prisma.projectMember.findMany({
          where: { organizationId, projectId: project.id, memberId: { in: part } },
          select: { memberId: true },
        }),
        prisma.teamMember.findMany({
          where: {
            organizationId,
            memberId: { in: part },
            team: { projects: { some: { projectId: project.id } } },
          },
          select: { memberId: true },
        }),
      ]);
      for (const r of [...direct, ...viaTeam]) sees.add(r.memberId);
    }
  }

  const map = new Map<string, RefMember>();
  for (const m of found) {
    map.set(fold(m.email), {
      id: m.id,
      name: m.name,
      canWork: can(m.role as Parameters<typeof can>[0], 'issues.create'),
      canSeeProject: sees.has(m.id),
    });
  }
  return map;
}

async function findLabels(organizationId: string, names: string[]) {
  const map = new Map<string, { id: string; name: string }>();
  for (const part of chunks(names)) {
    const rows = await prisma.label.findMany({
      where: { organizationId, name: { in: part } },
      select: { id: true, name: true },
    });
    for (const l of rows) map.set(fold(l.name), l);
  }
  return map;
}

/** Issues named as parents by key. Only issues the caller can see, not deleted, not merged away. */
async function findExistingParents(ctx: OrgContext, keys: string[]) {
  const map = new Map<string, RefParent>();
  if (keys.length === 0) return map;
  if (keys.length > IMPORT_MAX_EXISTING_PARENTS) {
    throw new AppError(
      422,
      'TOO_MANY_PARENT_REFERENCES',
      `The file names more than ${IMPORT_MAX_EXISTING_PARENTS.toLocaleString('en-US')} different existing issues as parents`,
    );
  }
  const organizationId = ctx.organization.id;
  const byProject = new Map<string, number[]>();
  for (const k of keys) {
    const parsed = parseIssueKey(k);
    if (parsed) byProject.set(parsed.projectKey, [...(byProject.get(parsed.projectKey) ?? []), parsed.number]);
  }
  if (byProject.size > 50) {
    throw new AppError(422, 'TOO_MANY_PARENT_REFERENCES', 'The file names parents in more than 50 different projects');
  }
  const found = await prisma.issue.findMany({
    where: {
      AND: [
        { organizationId, deletedAt: null, mergedIntoId: null },
        visibleTo(ctx),
        {
          OR: [...byProject].map(([key, numbers]) => ({
            project: { key },
            number: { in: numbers },
          })),
        },
      ],
    },
    select: {
      id: true,
      number: true,
      parentId: true,
      projectId: true,
      project: { select: { key: true } },
      type: { select: { icon: true } },
      _count: { select: { subtasks: { where: { deletedAt: null } } } },
    },
  });

  // Levels above each parent, from their own parent links. A trashed ancestor still holds its place.
  const parentOf = new Map<string, string | null>(found.map((f) => [f.id, f.parentId]));
  let frontier = [...new Set(found.flatMap((f) => (f.parentId && !parentOf.has(f.parentId) ? [f.parentId] : [])))];
  for (let level = 0; level < 4 && frontier.length > 0; level += 1) {
    const up = await prisma.issue.findMany({
      where: { organizationId, id: { in: frontier } },
      select: { id: true, parentId: true },
    });
    for (const u of up) parentOf.set(u.id, u.parentId);
    frontier = [...new Set(up.flatMap((u) => (u.parentId && !parentOf.has(u.parentId) ? [u.parentId] : [])))];
  }
  const depthOf = (id: string) => {
    let depth = 1;
    let at = parentOf.get(id) ?? null;
    while (at && depth < 8) {
      depth += 1;
      at = parentOf.get(at) ?? null;
    }
    return depth;
  };
  for (const f of found) {
    const key = `${f.project.key}-${f.number}`;
    map.set(key, {
      id: f.id,
      key,
      projectId: f.projectId,
      isEpic: isEpicType(f.type),
      depth: depthOf(f.id),
      children: f._count.subtasks,
    });
  }
  return map;
}
