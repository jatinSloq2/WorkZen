import type { User } from '@prisma/client';
import { maskToWorkingDays } from '@work/shared';
import { AppError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { recordSecurityEvent } from '../audit/security-events';
import * as sessions from '../sessions/sessions.service';
import * as twoFactor from '../two-factor/two-factor.service';
import * as repo from './data-export.repository';

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Cuts a list at the limit and says whether it was cut. */
function capped<T, R>(rows: T[], map: (row: T) => R) {
  const truncated = rows.length > repo.EXPORT_LIST_LIMIT;
  return { items: rows.slice(0, repo.EXPORT_LIST_LIMIT).map(map), truncated };
}

/**
 * Everything the person can already see about themselves, as plain data. Built from their own
 * rows only: no one else's email, no password or token hash, no secrets. Issues and comments are
 * limited to what they can still open. The membership id appears nowhere, only names and dates.
 */
export async function buildExport(user: User, currentSessionId: string) {
  const data = await repo.findUserWithMemberships(user.id);
  if (!data) throw new AppError(404, 'NOT_FOUND', 'Account not found');

  const workspaces = [];
  for (const m of data.memberships) {
    const orgId = m.organization.id;
    const [reported, assigned, comments] = await Promise.all([
      repo.listOwnIssues(orgId, m.role, m.id, 'reporter'),
      repo.listOwnIssues(orgId, m.role, m.id, 'assignee'),
      repo.listOwnComments(orgId, m.role, m.id),
    ]);
    const issue = (i: (typeof reported)[number]) => ({
      key: `${i.project.key}-${i.number}`,
      title: i.title,
      status: i.status.name,
      priority: i.priority,
      dueDate: i.dueDate ? day(i.dueDate) : null,
      createdAt: i.createdAt.toISOString(),
    });
    const reportedIssues = capped(reported, issue);
    const assignedIssues = capped(assigned, issue);
    const writtenComments = capped(comments, (c) => ({
      issue: `${c.issue.project.key}-${c.issue.number}`,
      text: c.bodyText,
      isReply: c.parentId !== null,
      createdAt: c.createdAt.toISOString(),
      editedAt: c.editedAt?.toISOString() ?? null,
    }));

    workspaces.push({
      organization: { id: orgId, name: m.organization.name, slug: m.organization.slug },
      role: m.role,
      joinedAt: m.joinedAt.toISOString(),
      profile: {
        designation: m.profile?.designation ?? null,
        department: m.profile?.department?.name ?? null,
      },
      teams: m.teamMemberships.map((t) => ({
        name: t.team.name,
        role: t.role,
        addedAt: t.addedAt.toISOString(),
      })),
      skills: m.skills.map((s) => s.name),
      capacity: m.capacities.map((c) => ({
        hoursPerWeek: Number(c.hoursPerWeek),
        effectiveFrom: day(c.effectiveFrom),
        workingDays: maskToWorkingDays(c.workingDays),
      })),
      timeOff: m.timeOffEntries.map((t) => ({
        startDate: day(t.startDate),
        endDate: day(t.endDate),
        halfDay: t.halfDay,
        type: t.type,
        status: t.status,
        reason: t.reason,
        decisionNote: t.decisionNote,
        decidedAt: t.decidedAt?.toISOString() ?? null,
        requestedAt: t.createdAt.toISOString(),
      })),
      issuesReported: reportedIssues.items,
      issuesAssigned: assignedIssues.items,
      comments: writtenComments.items,
      truncated: {
        issuesReported: reportedIssues.truncated,
        issuesAssigned: assignedIssues.truncated,
        comments: writtenComments.truncated,
      },
    });
  }

  return {
    format: 'workhuddle-personal-data/1',
    exportedAt: new Date().toISOString(),
    account: {
      id: data.id,
      name: data.name,
      email: data.email,
      createdAt: data.createdAt.toISOString(),
      emailConfirmedAt: data.emailVerifiedAt?.toISOString() ?? null,
      lastSignInAt: data.lastLoginAt?.toISOString() ?? null,
      twoFactorEnabled: await twoFactor.isEnabled(user.id),
    },
    sessions: await sessions.list(user.id, currentSessionId),
    workspaces,
  };
}

/** Builds the export and records that it was made. */
export async function generate(user: User, currentSessionId: string) {
  const data = await buildExport(user, currentSessionId);
  await prisma.$transaction((tx) => recordSecurityEvent(tx, user.id, 'security.data_exported'));
  return data;
}
