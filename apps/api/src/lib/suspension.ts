import { prisma } from './prisma';

/**
 * Platform admin: suspended workspaces. Background jobs use these to leave a suspended workspace
 * alone (recurring tasks and imports wait, no email goes out). The API itself is guarded by one
 * check in `requireOrgMember` (middleware/organization.ts).
 */

/** The ids of suspended organizations. Few by nature, so a job can exclude them with `notIn`. */
export async function suspendedOrgIds(): Promise<string[]> {
  const rows = await prisma.organization.findMany({
    where: { suspendedAt: { not: null } },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

export async function isOrgSuspended(organizationId: string): Promise<boolean> {
  const row = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { suspendedAt: true },
  });
  return Boolean(row?.suspendedAt);
}
