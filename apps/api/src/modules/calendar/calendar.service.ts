import { createHash, randomBytes } from 'node:crypto';
import { env } from '../../config/env';
import { AppError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import { canManageIntegrations, forbidden } from '../integrations/integrations.permissions';
import * as events from './calendar.events';
import { toIcs } from './ics';

export const FEED_KINDS = ['my_due', 'my_time_off', 'team_time_off', 'holidays'] as const;
export type FeedKind = (typeof FEED_KINDS)[number];

const FEEDS = {
  my_due: { name: 'My due dates', load: events.myDue },
  my_time_off: { name: 'My time off', load: events.myTimeOff },
  team_time_off: { name: 'Team time off', load: events.teamTimeOff },
  holidays: { name: 'Company holidays', load: events.holidays },
};

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

async function isEnabled(organizationId: string) {
  return (await prisma.calendarSettings.findUnique({ where: { organizationId } }))?.enabled ?? false;
}

export async function overview(ctx: OrgContext) {
  const [enabled, canSeeTeam, feeds] = await Promise.all([
    isEnabled(ctx.organization.id),
    events.seesTeam(ctx),
    prisma.calendarFeed.findMany({
      where: { organizationId: ctx.organization.id, memberId: ctx.membership.id },
    }),
  ]);
  return {
    enabled,
    canSeeTeam,
    feeds: feeds.map((f) => ({
      kind: f.kind,
      createdAt: f.createdAt.toISOString(),
      lastUsedAt: f.lastUsedAt?.toISOString() ?? null,
    })),
  };
}

export async function saveSettings(ctx: OrgContext, enabled: boolean) {
  if (!canManageIntegrations(ctx.membership.role)) throw forbidden();
  const organizationId = ctx.organization.id;
  if ((await isEnabled(organizationId)) === enabled) return { enabled };
  await prisma.$transaction(async (tx) => {
    await tx.calendarSettings.upsert({
      where: { organizationId },
      create: { organizationId, enabled },
      update: { enabled },
    });
    await audit.record(tx, {
      organizationId,
      actorId: ctx.user.id,
      action: 'calendar.settings_changed',
      resourceType: 'calendar_feed',
      metadata: { enabled },
    });
  });
  return { enabled };
}

/** Creates the link, or replaces it (the old one stops at once). The link is returned only here. */
export async function createFeed(ctx: OrgContext, kind: FeedKind) {
  const organizationId = ctx.organization.id;
  const memberId = ctx.membership.id;
  if (!(await isEnabled(organizationId))) {
    throw new AppError(409, 'CALENDAR_OFF', 'Calendar feeds are turned off');
  }
  if (kind === 'team_time_off' && !(await events.seesTeam(ctx))) throw forbidden();

  const token = `wh_cal_${randomBytes(32).toString('base64url')}`;
  await prisma.$transaction(async (tx) => {
    const row = await tx.calendarFeed.upsert({
      where: { memberId_kind: { memberId, kind } },
      create: { organizationId, memberId, kind, tokenHash: hash(token) },
      update: { tokenHash: hash(token), lastUsedAt: null, createdAt: new Date() },
    });
    await audit.record(tx, {
      organizationId,
      actorId: ctx.user.id,
      action: 'calendar.feed_created',
      resourceType: 'calendar_feed',
      resourceId: row.id,
      metadata: { kind },
    });
  });
  return { url: `${env.WEB_ORIGIN}/api/calendar/${token}.ics` };
}

export async function revokeFeed(ctx: OrgContext, kind: FeedKind) {
  const organizationId = ctx.organization.id;
  await prisma.$transaction(async (tx) => {
    const removed = await tx.calendarFeed.deleteMany({
      where: { organizationId, memberId: ctx.membership.id, kind },
    });
    if (removed.count === 0) return;
    await audit.record(tx, {
      organizationId,
      actorId: ctx.user.id,
      action: 'calendar.feed_revoked',
      resourceType: 'calendar_feed',
      metadata: { kind },
    });
  });
}

/**
 * The public side. Returns null (a 404) for a wrong or revoked link, a removed member, a suspended
 * workspace or feeds that are turned off, so none of these can be told apart.
 */
export async function readFeed(token: string): Promise<string | null> {
  const feed = await prisma.calendarFeed.findUnique({
    where: { tokenHash: hash(token) },
    include: { member: { include: { user: true, organization: true } } },
  });
  if (!feed) return null;
  const { user, organization, ...membership } = feed.member;
  if (organization.suspendedAt || !(await isEnabled(organization.id))) return null;

  if (!feed.lastUsedAt || Date.now() - feed.lastUsedAt.getTime() > 60_000) {
    await prisma.calendarFeed.updateMany({ where: { id: feed.id }, data: { lastUsedAt: new Date() } });
  }
  const { name, load } = FEEDS[feed.kind];
  return toIcs(`${name} (${organization.name})`, await load({ user, organization, membership }));
}
