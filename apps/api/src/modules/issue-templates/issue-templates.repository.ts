import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const include = {
  projects: { select: { projectId: true } },
  labels: { select: { labelId: true } },
  items: {
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    include: { labels: { select: { labelId: true } } },
  },
} satisfies Prisma.IssueTemplateInclude;

export type TemplateRow = Prisma.IssueTemplateGetPayload<{ include: typeof include }>;
export type ItemRow = TemplateRow['items'][number];

/** Live templates only. Soft-deleted rows are never read back. */
export const listLive = (organizationId: string, db: Db = prisma) =>
  db.issueTemplate.findMany({
    where: { organizationId, deletedAt: null },
    include,
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });

export const findLive = (organizationId: string, id: string, db: Db = prisma) =>
  db.issueTemplate.findFirst({ where: { organizationId, id, deletedAt: null }, include });

export const countLive = (organizationId: string, db: Db = prisma) =>
  db.issueTemplate.count({ where: { organizationId, deletedAt: null } });

/** The column collation ignores case, so "Weekly report" finds "weekly REPORT". */
export const findLiveByName = (
  organizationId: string,
  name: string,
  exceptId: string | null,
  db: Db = prisma,
) =>
  db.issueTemplate.findFirst({
    where: { organizationId, deletedAt: null, name, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });

export const createTemplate = (data: Prisma.IssueTemplateUncheckedCreateInput, db: Db) =>
  db.issueTemplate.create({ data, select: { id: true } });

export const updateTemplate = (
  organizationId: string,
  id: string,
  data: Prisma.IssueTemplateUncheckedUpdateInput,
  db: Db,
) => db.issueTemplate.updateMany({ where: { organizationId, id, deletedAt: null }, data });

export const softDelete = (organizationId: string, id: string, db: Db) =>
  db.issueTemplate.updateMany({
    where: { organizationId, id, deletedAt: null },
    data: { deletedAt: new Date() },
  });

/** Drops the links, labels and items of a template before they are written again. */
export async function clearChildren(organizationId: string, templateId: string, db: Db) {
  await db.issueTemplateProject.deleteMany({ where: { organizationId, templateId } });
  await db.issueTemplateLabel.deleteMany({ where: { organizationId, templateId } });
  // Item labels go with their items (cascade); items go parents first by the cascade on parent_id.
  await db.issueTemplateItem.deleteMany({ where: { organizationId, templateId, parentId: null } });
}

export const linkProjects = (
  organizationId: string,
  templateId: string,
  projectIds: string[],
  db: Db,
) =>
  projectIds.length === 0
    ? Promise.resolve()
    : db.issueTemplateProject.createMany({
        data: projectIds.map((projectId) => ({ organizationId, templateId, projectId })),
      });

export const linkLabels = (
  organizationId: string,
  templateId: string,
  labelIds: string[],
  db: Db,
) =>
  labelIds.length === 0
    ? Promise.resolve()
    : db.issueTemplateLabel.createMany({
        data: labelIds.map((labelId) => ({ organizationId, templateId, labelId })),
      });

export const createItem = (data: Prisma.IssueTemplateItemUncheckedCreateInput, db: Db) =>
  db.issueTemplateItem.create({ data, select: { id: true } });

export const linkItemLabels = (
  organizationId: string,
  itemId: string,
  labelIds: string[],
  db: Db,
) =>
  labelIds.length === 0
    ? Promise.resolve()
    : db.issueTemplateItemLabel.createMany({
        data: labelIds.map((labelId) => ({ organizationId, itemId, labelId })),
      });

// ---------- Lookups used to check what a template points at ----------

export const findTypes = (organizationId: string, ids: string[], db: Db = prisma) =>
  ids.length === 0
    ? Promise.resolve([])
    : db.issueType.findMany({
        where: { organizationId, id: { in: ids } },
        select: { id: true, icon: true },
      });

export const existingLabelIds = async (organizationId: string, ids: string[], db: Db = prisma) =>
  ids.length === 0
    ? new Set<string>()
    : new Set(
        (
          await db.label.findMany({
            where: { organizationId, id: { in: ids } },
            select: { id: true },
          })
        ).map((l) => l.id),
      );

/** The projects among `ids` that exist in this workspace and match `visible`. */
export const projectsAmong = (
  organizationId: string,
  ids: string[],
  visible: Prisma.ProjectWhereInput,
  db: Db = prisma,
) =>
  ids.length === 0
    ? Promise.resolve([])
    : db.project.findMany({
        where: { AND: [{ organizationId, id: { in: ids } }, visible] },
        select: { id: true, name: true, ownerId: true, managerId: true, archivedAt: true },
      });

/** Live custom field definitions by id, for checking values stored on a template. */
export const liveFields = (organizationId: string, ids: string[], db: Db = prisma) =>
  ids.length === 0
    ? Promise.resolve([])
    : db.customFieldDefinition.findMany({
        where: { organizationId, id: { in: ids }, deletedAt: null },
        include: { options: { select: { id: true } } },
      });
