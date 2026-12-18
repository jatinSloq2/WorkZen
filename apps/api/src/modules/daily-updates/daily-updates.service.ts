import type {
  DailyFeedDto,
  DailyFeedQuery,
  DailyUpdateDto,
  MyDailyUpdateDto,
  SaveDailyUpdateInput,
} from '@work/shared';
import { can, issueKey, scopeFor, todayIn } from '@work/shared';
import { AppError, fieldError, isUniqueViolation } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import { visibleIssueIds } from '../accountability/accountability.access';
import * as repo from './daily-updates.repository';

const toDate = (v: string) => new Date(`${v}T00:00:00.000Z`);
const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

/**
 * An update is readable by its author, and by a teammate who can see EVERY issue it links. A
 * reader who cannot open one of the linked issues (a private project) gets no part of the update,
 * so its text cannot leak work from a project they are not in. What a reader sees of an update
 * they may read is only the issues they may open.
 */
async function readable(ctx: OrgContext, rows: repo.DailyUpdateRow[]) {
  const ids = [...new Set(rows.flatMap((r) => r.issues.map((i) => i.issue.id)))];
  const visible = await visibleIssueIds(ctx.organization.id, ids, ctx.membership.role, ctx.membership.id);
  const out: DailyUpdateDto[] = [];
  for (const r of rows) {
    const mine = r.memberId === ctx.membership.id;
    const seesAll = r.issues.every((i) => visible.has(i.issue.id));
    if (!mine && !seesAll) continue;
    out.push({
      id: r.id,
      member: { id: r.member.id, name: r.member.user.name },
      date: dateOnly(r.updateDate),
      done: r.done,
      next: r.next,
      blocked: r.blocked,
      issues: r.issues
        .filter((i) => visible.has(i.issue.id))
        .map((i) => ({
          id: i.issue.id,
          key: issueKey(i.issue.project.key, i.issue.number),
          title: i.issue.title,
          status: i.issue.status,
        }))
        .sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true })),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    });
  }
  return out;
}

// ---------- My update ----------

/** The caller's own update for a day (today by default). Only today's can be written. */
export async function mine(ctx: OrgContext, date?: string): Promise<MyDailyUpdateDto> {
  const today = todayIn(ctx.organization.timezone);
  const day = date ?? today;
  const row = await repo.findOne(ctx.organization.id, ctx.membership.id, toDate(day));
  return {
    date: day,
    update: row ? ((await readable(ctx, [row]))[0] ?? null) : null,
    canWrite: day === today && can(ctx.membership.role, 'daily_updates.write'),
  };
}

/**
 * Saves the caller's update for today: one per person per day, editable the whole day. The
 * linked issues must be ones the author can open. Two saves at the same moment end as one row
 * (a unique key on person and day), the later one winning.
 */
export async function save(ctx: OrgContext, input: SaveDailyUpdateInput): Promise<MyDailyUpdateDto> {
  if (!can(ctx.membership.role, 'daily_updates.write')) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to do this');
  }
  const today = todayIn(ctx.organization.timezone);
  const date = toDate(today);

  if (input.issueIds.length > 0) {
    const visible = await visibleIssueIds(
      ctx.organization.id,
      input.issueIds,
      ctx.membership.role,
      ctx.membership.id,
    );
    if (input.issueIds.some((id) => !visible.has(id))) {
      throw fieldError(422, 'VALIDATION_FAILED', 'issueIds', 'Link only issues you can open');
    }
  }

  const write = () =>
    prisma.$transaction(async (tx) => {
      const existing = await repo.findForMember(ctx.organization.id, ctx.membership.id, date, tx);
      const fields = { done: input.done ?? null, next: input.next ?? null, blocked: input.blocked ?? null };
      const id = existing
        ? (await repo.update(existing.id, fields, tx)).id
        : (
            await repo.create(
              {
                organizationId: ctx.organization.id,
                memberId: ctx.membership.id,
                updateDate: date,
                ...fields,
              },
              tx,
            )
          ).id;
      await repo.replaceIssues(ctx.organization.id, id, input.issueIds, tx);
    });
  try {
    await write();
  } catch (err) {
    // Another save of the same day won the insert: this one is now an update.
    if (!isUniqueViolation(err)) throw err;
    await write();
  }
  return mine(ctx);
}

// ---------- Team feed ----------

/**
 * One day of updates from one team. Teammates read their team's; owners and admins any team's.
 * Alphabetical by person. Nobody is ranked, counted or listed as missing.
 */
export async function feed(ctx: OrgContext, query: DailyFeedQuery): Promise<DailyFeedDto> {
  const scope = scopeFor(ctx.membership.role, 'daily_updates.view');
  if (!scope) throw new AppError(403, 'FORBIDDEN', 'You do not have permission to do this');
  const today = todayIn(ctx.organization.timezone);
  const date = query.date ?? today;

  const teams = await repo.listTeams(ctx.organization.id, scope === 'all' ? null : ctx.membership.id);
  const team = query.teamId ? (teams.find((t) => t.id === query.teamId) ?? null) : (teams[0] ?? null);
  // A team the caller is not in (or one from another workspace) answers like a team that is not there.
  if (query.teamId && !team) throw new AppError(404, 'TEAM_NOT_FOUND', 'Team not found');

  const rows = team
    ? await repo.listForDay(ctx.organization.id, team.members.map((m) => m.memberId), toDate(date))
    : [];
  const updates = (await readable(ctx, rows)).sort(
    (a, b) => a.member.name.localeCompare(b.member.name) || a.member.id.localeCompare(b.member.id),
  );
  return {
    date,
    today,
    teams: teams.map((t) => ({ id: t.id, name: t.name })),
    team: team ? { id: team.id, name: team.name } : null,
    updates,
  };
}
