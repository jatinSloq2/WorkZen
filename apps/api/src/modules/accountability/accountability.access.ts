import type { Scope } from '@work/shared';
import { scopeFor } from '@work/shared';
import { AppError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import { visibleIssues } from '../issues/issues.repository';
import * as workloadRepo from '../workload/workload.repository';

/** Which of these issues the viewer may open. Always the same `visibleIssues` filter as every issue read. */
export async function visibleIssueIds(
  organizationId: string,
  ids: string[],
  role: string,
  memberId: string,
) {
  if (ids.length === 0) return new Set<string>();
  const rows = await prisma.issue.findMany({
    where: { organizationId, id: { in: ids }, ...visibleIssues(role, memberId) },
    select: { id: true },
  });
  return new Set(rows.map((r) => r.id));
}

export type TimeReach = {
  scope: Scope;
  /** Owners and admins: every person in the workspace. */
  all: boolean;
  /** Everyone else: the people they may read (always includes themselves). */
  ids: Set<string>;
};

/**
 * Whose time the caller may read (`timesheets.view`): owners and admins everyone; a manager the
 * people in projects they belong to; a team lead the people in their teams; an employee only
 * themselves. The same reach as the workload screen. A person's own time is always readable.
 */
export async function timeReach(ctx: OrgContext): Promise<TimeReach> {
  const { organization, membership } = ctx;
  const scope = scopeFor(membership.role, 'timesheets.view');
  if (!scope) throw new AppError(403, 'FORBIDDEN', 'You do not have permission to do this');
  const ids = new Set<string>([membership.id]);
  if (scope === 'team') {
    const teams = await workloadRepo.listLedTeams(organization.id, membership.id);
    for (const t of teams) for (const m of t.members) ids.add(m.memberId);
  } else if (scope === 'project') {
    for (const id of await workloadRepo.projectPeopleIds(organization.id, membership.id)) ids.add(id);
  }
  return { scope, all: scope === 'all', ids };
}
