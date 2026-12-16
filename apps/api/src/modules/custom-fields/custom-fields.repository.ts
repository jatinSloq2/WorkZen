import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const include = {
  options: { orderBy: [{ position: 'asc' }, { id: 'asc' }] },
  projects: { select: { projectId: true } },
  _count: { select: { values: true } },
} satisfies Prisma.CustomFieldDefinitionInclude;

export type DefinitionRow = Prisma.CustomFieldDefinitionGetPayload<{ include: typeof include }>;

const order: Prisma.CustomFieldDefinitionOrderByWithRelationInput[] = [
  { position: 'asc' },
  { createdAt: 'asc' },
  { id: 'asc' },
];

/** The workspace's fields: the live ones, or (for admins who may purge) the hidden ones. */
export const listDefinitions = (organizationId: string, deleted: boolean, db: Db = prisma) =>
  db.customFieldDefinition.findMany({
    where: { organizationId, deletedAt: deleted ? { not: null } : null },
    include,
    orderBy: order,
  });

/** The live fields that apply to a project: workspace-wide ones and ones assigned to it. */
export const applicableTo = (organizationId: string, projectId: string, db: Db = prisma) =>
  db.customFieldDefinition.findMany({
    where: {
      organizationId,
      deletedAt: null,
      OR: [{ scope: 'organization' }, { projects: { some: { projectId } } }],
    },
    include,
    orderBy: order,
  });

export const findDefinition = (organizationId: string, id: string, db: Db = prisma) =>
  db.customFieldDefinition.findFirst({ where: { id, organizationId }, include });

export const countLive = (organizationId: string, db: Db = prisma) =>
  db.customFieldDefinition.count({ where: { organizationId, deletedAt: null } });

/** A live field with this name. The column collation ignores case, so "Region" finds "region". */
export const findLiveByName = (
  organizationId: string,
  name: string,
  exceptId: string | null,
  db: Db = prisma,
) =>
  db.customFieldDefinition.findFirst({
    where: {
      organizationId,
      deletedAt: null,
      name,
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });

export async function nextPosition(organizationId: string, db: Db = prisma) {
  const last = await db.customFieldDefinition.aggregate({
    where: { organizationId },
    _max: { position: true },
  });
  return (last._max.position ?? -1) + 1;
}

/** Which of these ids are projects of the workspace. */
export const existingProjectIds = async (organizationId: string, ids: string[], db: Db = prisma) =>
  (
    await db.project.findMany({
      where: { organizationId, id: { in: ids } },
      select: { id: true },
    })
  ).map((p) => p.id);

/** Of these projects, the ones `visible` lets the viewer see. */
export const visibleProjectIds = async (
  organizationId: string,
  ids: string[],
  visible: Prisma.ProjectWhereInput,
) =>
  ids.length === 0
    ? new Set<string>()
    : new Set(
        (
          await prisma.project.findMany({
            where: { AND: [{ organizationId, id: { in: ids } }, visible] },
            select: { id: true },
          })
        ).map((p) => p.id),
      );

/** The ids of the fields this issue holds a value for. */
export async function filledFieldIds(organizationId: string, issueId: string, db: Db = prisma) {
  const rows = await db.customFieldValue.findMany({
    where: { organizationId, issueId },
    select: { fieldId: true },
  });
  return new Set(rows.map((r) => r.fieldId));
}

export const findValue = (issueId: string, fieldId: string, db: Db) =>
  db.customFieldValue.findFirst({ where: { issueId, fieldId }, select: { id: true } });

const valueInclude = {
  field: {
    select: {
      id: true,
      type: true,
      scope: true,
      projects: { select: { projectId: true } },
    },
  },
  member: { select: { user: { select: { name: true } } } },
  options: { select: { option: { select: { id: true, label: true, position: true } } } },
} satisfies Prisma.CustomFieldValueInclude;

export type ValueRow = Prisma.CustomFieldValueGetPayload<{ include: typeof valueInclude }>;

/** Stored values of live fields for a set of issues. Hidden (deleted) fields are left out. */
export const valuesForIssues = (organizationId: string, issueIds: string[], db: Db = prisma) =>
  issueIds.length === 0
    ? Promise.resolve([] as ValueRow[])
    : db.customFieldValue.findMany({
        where: { organizationId, issueId: { in: issueIds }, field: { deletedAt: null } },
        include: valueInclude,
      });
