import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import type { IntegrationKindName } from './integrations.schemas';

type Db = Prisma.TransactionClient | typeof prisma;

/** Every query takes the organization id, so no row of another workspace can be reached. */
const withCreator = {
  createdBy: { select: { id: true, user: { select: { name: true } } } },
} satisfies Prisma.IntegrationConnectionInclude;

export const listSettings = (organizationId: string) =>
  prisma.integrationSetting.findMany({ where: { organizationId } });

export const findSetting = (organizationId: string, kind: IntegrationKindName, db: Db = prisma) =>
  db.integrationSetting.findUnique({ where: { organizationId_kind: { organizationId, kind } } });

export const saveSetting = (organizationId: string, kind: IntegrationKindName, enabled: boolean, db: Db) =>
  db.integrationSetting.upsert({
    where: { organizationId_kind: { organizationId, kind } },
    create: { organizationId, kind, enabled },
    update: { enabled },
  });

export const listConnections = (organizationId: string) =>
  prisma.integrationConnection.findMany({
    where: { organizationId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: withCreator,
  });

export const findConnection = (organizationId: string, id: string, db: Db = prisma) =>
  db.integrationConnection.findFirst({ where: { organizationId, id }, include: withCreator });

export const createConnection = (data: Prisma.IntegrationConnectionUncheckedCreateInput, db: Db) =>
  db.integrationConnection.create({ data, include: withCreator });

export const updateConnections = (
  where: Prisma.IntegrationConnectionWhereInput & { organizationId: string },
  data: Prisma.IntegrationConnectionUncheckedUpdateManyInput,
  db: Db = prisma,
) => db.integrationConnection.updateMany({ where, data });

export const deleteConnection = async (organizationId: string, id: string, db: Db) =>
  (await db.integrationConnection.deleteMany({ where: { organizationId, id } })).count;
