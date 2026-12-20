import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const include = {
  milestones: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
  fields: { select: { fieldId: true } },
  issueTemplates: { select: { issueTemplateId: true, position: true }, orderBy: { position: 'asc' } },
  createdBy: { select: { id: true, user: { select: { name: true } } } },
} satisfies Prisma.ProjectTemplateInclude;

export type TemplateRow = Prisma.ProjectTemplateGetPayload<{ include: typeof include }>;

/** Live templates only. Soft-deleted rows are never read back. */
export const listLive = (organizationId: string, db: Db = prisma) =>
  db.projectTemplate.findMany({
    where: { organizationId, deletedAt: null },
    include,
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });

export const findLive = (organizationId: string, id: string, db: Db = prisma) =>
  db.projectTemplate.findFirst({ where: { organizationId, id, deletedAt: null }, include });

export const countLive = (organizationId: string, db: Db = prisma) =>
  db.projectTemplate.count({ where: { organizationId, deletedAt: null } });

export const createTemplate = (data: Prisma.ProjectTemplateUncheckedCreateInput, db: Db) =>
  db.projectTemplate.create({ data, select: { id: true } });

export const updateTemplate = (
  organizationId: string,
  id: string,
  data: Prisma.ProjectTemplateUncheckedUpdateInput,
  db: Db,
) => db.projectTemplate.updateMany({ where: { organizationId, id, deletedAt: null }, data });

/** Frees the name too: a NULL live_slot never collides in the unique name index. */
export const softDelete = (organizationId: string, id: string, db: Db) =>
  db.projectTemplate.updateMany({
    where: { organizationId, id, deletedAt: null },
    data: { deletedAt: new Date(), liveSlot: null },
  });

export type PartsInput = {
  milestones: { name: string; description?: string | null; dueOffsetDays: number | null }[];
  fieldIds: string[];
  issueTemplateIds: string[];
};

/** Drops the parts of a template before they are written again. */
export async function clearParts(organizationId: string, templateId: string, db: Db) {
  const where = { organizationId, templateId };
  await db.projectTemplateMilestone.deleteMany({ where });
  await db.projectTemplateField.deleteMany({ where });
  await db.projectTemplateIssueTemplate.deleteMany({ where });
}

export async function writeParts(
  organizationId: string,
  templateId: string,
  parts: PartsInput,
  db: Db,
) {
  if (parts.milestones.length > 0) {
    await db.projectTemplateMilestone.createMany({
      data: parts.milestones.map((m, position) => ({
        organizationId,
        templateId,
        name: m.name,
        description: m.description ?? null,
        dueOffsetDays: m.dueOffsetDays,
        position,
      })),
    });
  }
  if (parts.fieldIds.length > 0) {
    await db.projectTemplateField.createMany({
      data: parts.fieldIds.map((fieldId) => ({ organizationId, templateId, fieldId })),
    });
  }
  if (parts.issueTemplateIds.length > 0) {
    await db.projectTemplateIssueTemplate.createMany({
      data: parts.issueTemplateIds.map((issueTemplateId, position) => ({
        organizationId,
        templateId,
        issueTemplateId,
        position,
      })),
    });
  }
}

// ---------- What a template points at ----------

/** Custom field definitions of this workspace, live or deleted. Another workspace's ids are absent. */
export const fieldsByIds = (organizationId: string, ids: string[], db: Db = prisma) =>
  ids.length === 0
    ? Promise.resolve([])
    : db.customFieldDefinition.findMany({
        where: { organizationId, id: { in: ids } },
        select: { id: true, name: true, type: true, required: true, scope: true, deletedAt: true },
      });

export const liveFieldIds = async (organizationId: string, ids: string[], db: Db = prisma) =>
  new Set(
    (
      ids.length === 0
        ? []
        : await db.customFieldDefinition.findMany({
            where: { organizationId, id: { in: ids }, deletedAt: null },
            select: { id: true },
          })
    ).map((f) => f.id),
  );

/** Issue templates of this workspace, live or deleted. */
export const issueTemplatesByIds = (organizationId: string, ids: string[], db: Db = prisma) =>
  ids.length === 0
    ? Promise.resolve([])
    : db.issueTemplate.findMany({
        where: { organizationId, id: { in: ids } },
        select: {
          id: true,
          name: true,
          scope: true,
          deletedAt: true,
          _count: { select: { items: true } },
        },
      });

/** The live custom fields that apply to every project of the workspace. */
export const organizationFieldIds = async (organizationId: string, db: Db = prisma) =>
  (
    await db.customFieldDefinition.findMany({
      where: { organizationId, deletedAt: null, scope: 'organization' },
      select: { id: true },
    })
  ).map((f) => f.id);

/** The live custom fields linked to one project. */
export const linkedFieldIds = async (organizationId: string, projectId: string, db: Db = prisma) =>
  (
    await db.customFieldProject.findMany({
      where: { organizationId, projectId, field: { deletedAt: null } },
      select: { fieldId: true },
      orderBy: { field: { position: 'asc' } },
    })
  ).map((l) => l.fieldId);

// ---------- Applying a template to a new project ----------

export const linkFieldsToProject = (
  organizationId: string,
  projectId: string,
  fieldIds: string[],
  db: Db,
) =>
  fieldIds.length === 0
    ? Promise.resolve({ count: 0 })
    : db.customFieldProject.createMany({
        data: fieldIds.map((fieldId) => ({ organizationId, projectId, fieldId })),
        skipDuplicates: true,
      });

export const setProjectStages = (
  organizationId: string,
  projectId: string,
  data: { reviewRequired: boolean; testingRequired: boolean },
  db: Db,
) => db.project.updateMany({ where: { id: projectId, organizationId }, data });

export const createProjectMilestones = (
  organizationId: string,
  projectId: string,
  rows: { name: string; description: string | null; dueDate: Date | null }[],
  db: Db,
) =>
  rows.length === 0
    ? Promise.resolve({ count: 0 })
    : db.milestone.createMany({
        data: rows.map((m) => ({ organizationId, projectId, ...m })),
      });

/**
 * Removes a project that was created for a template and could not be finished, with everything
 * that hangs off it (milestones, field links; both cascade) and the log entry its creation wrote.
 */
export async function removeUnfinishedProject(organizationId: string, projectId: string) {
  await prisma.$transaction(async (tx) => {
    await tx.activityLog.deleteMany({
      where: { organizationId, resourceType: 'project', resourceId: projectId },
    });
    await tx.project.deleteMany({ where: { id: projectId, organizationId } });
  });
}
