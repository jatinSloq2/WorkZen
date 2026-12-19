import type { Organization, OrganizationMember, User } from '@prisma/client';
import type {
  CreateOrganizationInput,
  OrganizationDto,
  OrganizationSummaryDto,
  OverviewDto,
  Role,
  UpdateOrganizationInput,
} from '@work/shared';
import { can } from '@work/shared';
import { AppError, isUniqueViolation } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { slugCandidates, slugify } from '../../lib/slug';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import { ensureFreeSubscription } from '../billing/billing.limits';
import { countOpenInvitations } from '../invitations/invitations.repository';
import { seedIssueDefaults } from '../issues/issues.defaults';
import { countOpenAssignedTo, visibleIssues } from '../issues/issues.repository';
import { visibleProjects } from '../projects/projects.repository';
import * as repo from './organizations.repository';

export const toOrganizationDto = (o: Organization): OrganizationDto => ({
  id: o.id,
  name: o.name,
  slug: o.slug,
  timezone: o.timezone,
  createdAt: o.createdAt.toISOString(),
});

export const toSummaryDto = (
  o: Organization,
  m: Pick<OrganizationMember, 'id' | 'role' | 'joinedAt'>,
): OrganizationSummaryDto => ({
  ...toOrganizationDto(o),
  memberId: m.id,
  role: m.role,
  joinedAt: m.joinedAt.toISOString(),
});

export async function listMine(userId: string): Promise<OrganizationSummaryDto[]> {
  const rows = await repo.listMembershipsForUser(userId);
  return rows.map((row) => toSummaryDto(row.organization, row));
}

const slugTaken = () =>
  new AppError(409, 'SLUG_TAKEN', 'That address is already taken', {
    slug: ['That address is already taken'],
  });

/** The creator becomes the owner. The organization, the membership and the log entry commit together. */
export async function create(user: User, input: CreateOrganizationInput) {
  const candidates = input.slug ? [input.slug] : slugCandidates(slugify(input.name));

  for (const slug of candidates) {
    try {
      return await prisma.$transaction(async (tx) => {
        const org = await repo.createOrganization(
          { name: input.name, slug, timezone: input.timezone },
          tx,
        );
        const member = await repo.createMember(
          { organizationId: org.id, userId: user.id, role: 'owner' },
          tx,
        );
        await seedIssueDefaults(tx, org.id);
        await ensureFreeSubscription(tx, org.id);
        await audit.record(tx, {
          organizationId: org.id,
          actorId: user.id,
          action: 'organization.created',
          resourceType: 'organization',
          resourceId: org.id,
          metadata: { name: org.name, slug: org.slug },
        });
        return toSummaryDto(org, member);
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      if (input.slug) throw slugTaken();
    }
  }
  throw slugTaken();
}

export async function update(ctx: OrgContext, input: UpdateOrganizationInput) {
  const { organization, user } = ctx;
  const changes: Record<string, { from: string; to: string }> = {};
  if (input.name !== undefined && input.name !== organization.name) {
    changes.name = { from: organization.name, to: input.name };
  }
  if (input.timezone !== undefined && input.timezone !== organization.timezone) {
    changes.timezone = { from: organization.timezone, to: input.timezone };
  }
  if (Object.keys(changes).length === 0) return toOrganizationDto(organization);

  return prisma.$transaction(async (tx) => {
    const updated = await repo.updateOrganization(
      organization.id,
      { name: input.name, timezone: input.timezone },
      tx,
    );
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'organization.updated',
      resourceType: 'organization',
      resourceId: organization.id,
      metadata: changes,
    });
    return toOrganizationDto(updated);
  });
}

export async function overview(ctx: OrgContext): Promise<OverviewDto> {
  const { organization, membership } = ctx;
  const role: Role = membership.role;

  const liveVisible = {
    AND: [
      { organizationId: organization.id, archivedAt: null },
      visibleProjects(role, membership.id),
    ],
  };
  const [
    memberCount,
    grouped,
    pending,
    recent,
    teamCount,
    myTeams,
    projectCount,
    recentProjects,
    myOpenIssues,
  ] = await Promise.all([
    repo.countMembers(organization.id),
    repo.countMembersByRole(organization.id),
    can(role, 'members.manage') ? countOpenInvitations(organization.id, new Date()) : null,
    can(role, 'audit.read')
      ? audit.list(organization.id, { page: 1, pageSize: 8 }, organization.timezone)
      : null,
    prisma.team.count({ where: { organizationId: organization.id } }),
    prisma.teamMember.count({
      where: { organizationId: organization.id, memberId: membership.id },
    }),
    prisma.project.count({ where: liveVisible }),
    prisma.project.findMany({
      where: liveVisible,
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      take: 4,
      select: { id: true, key: true, name: true, status: true },
    }),
    countOpenAssignedTo(organization.id, membership.id, visibleIssues(role, membership.id)),
  ]);

  return {
    organization: toOrganizationDto(organization),
    role,
    memberCount,
    roleCounts: Object.fromEntries(grouped.map((g) => [g.role, g._count._all])),
    pendingInvitations: pending,
    recentActivity: recent?.items ?? null,
    teamCount,
    myTeamCount: myTeams,
    projectCount,
    recentProjects,
    myOpenIssueCount: myOpenIssues,
  };
}
