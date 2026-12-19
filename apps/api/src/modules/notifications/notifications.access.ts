import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { visibleProjects } from '../projects/projects.repository';

/**
 * Who may read a notification, in one place. A notification is checked when it is created and
 * again every time it is read, counted, emailed or pushed, because access can change in between:
 * a person removed from a private project must stop seeing what it sent them, old rows included.
 *
 * Three rules, all of them reusing the definitions other modules already depend on:
 *  1. The project must be visible to the person (`visibleProjects`, the one definition of
 *     "visible"). Notifications with no project (time off) skip this rule.
 *  2. An issue in the trash is visible to nobody, so its notifications are hidden too.
 *  3. A time off request is readable only while the person is still someone who decides that
 *     person's leave: an owner or admin, the reporting manager, or a lead of the team.
 */

export type Viewer = { id: string; role: string };

const sees = (role: string) => role === 'owner' || role === 'admin';

/** Rows of `notifications` this person may read. Combine it with the person's own id filter. */
export function accessWhere(viewer: Viewer): Prisma.NotificationWhereInput {
  const projectRule: Prisma.NotificationWhereInput = sees(viewer.role)
    ? {}
    : { OR: [{ projectId: null }, { project: visibleProjects(viewer.role, viewer.id) }] };

  const reach: Prisma.OrganizationMemberWhereInput[] = [
    { profile: { reportingManagerId: viewer.id } },
  ];
  if (viewer.role === 'team_lead') {
    reach.push({
      teamMemberships: { some: { team: { members: { some: { memberId: viewer.id, role: 'lead' } } } } },
    });
  }
  const timeOffRule: Prisma.NotificationWhereInput = sees(viewer.role)
    ? {}
    : viewer.role === 'viewer'
      ? { kind: { not: 'time_off_requested' } }
      : {
          OR: [
            { kind: { not: 'time_off_requested' } },
            { subjectMemberId: { not: null }, subject: { OR: reach } },
          ],
        };

  const issueRule: Prisma.NotificationWhereInput = {
    OR: [{ issueId: null }, { issue: { deletedAt: null } }],
  };
  return { AND: [projectRule, timeOffRule, issueRule] };
}

/** Which of these projects the person can open. One query, however many projects. */
export async function visibleProjectIds(
  organizationId: string,
  viewer: Viewer,
  projectIds: string[],
): Promise<Set<string>> {
  const unique = [...new Set(projectIds)];
  if (unique.length === 0) return new Set();
  const rows = await prisma.project.findMany({
    where: {
      AND: [{ organizationId, id: { in: unique } }, visibleProjects(viewer.role, viewer.id)],
    },
    select: { id: true },
  });
  return new Set(rows.map((r) => r.id));
}

/**
 * Whether `approver` still decides `subjectId`'s time off. Mirrors `approvalScope` in the time off
 * service, asked from the other side.
 */
export async function reachesTimeOffOf(
  organizationId: string,
  approver: Viewer,
  subjectId: string,
): Promise<boolean> {
  if (approver.id === subjectId || approver.role === 'viewer') return false;
  if (sees(approver.role)) return true;
  const report = await prisma.employeeProfile.findFirst({
    where: { organizationId, memberId: subjectId, reportingManagerId: approver.id },
    select: { id: true },
  });
  if (report) return true;
  if (approver.role !== 'team_lead') return false;
  const led = await prisma.teamMember.findFirst({
    where: {
      organizationId,
      memberId: subjectId,
      team: { members: { some: { memberId: approver.id, role: 'lead' } } },
    },
    select: { id: true },
  });
  return led !== null;
}
