import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env';
import { AppError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import { canManageIntegrations, forbidden } from '../integrations/integrations.permissions';
import * as integrations from '../integrations/integrations.service';
import * as issues from '../issues/issues.service';
import { visibleProjects } from '../projects/projects.repository';
import { redirectUri, slack, slackConfigured } from './slack.client';
import { readEvents, type SlackEvent } from './slack.schemas';

const SCOPES = [
  'chat:write',
  'chat:write.public',
  'channels:read',
  'groups:read',
  'users:read',
  'users:read.email',
];

function requireSlack() {
  if (!slackConfigured() || !env.INTEGRATION_ENCRYPTION_KEY) {
    throw new AppError(503, 'SLACK_NOT_CONFIGURED', 'Slack is not set up on this server');
  }
  return env.INTEGRATION_ENCRYPTION_KEY;
}

const sign = (body: string) =>
  createHmac('sha256', requireSlack()).update(`slack-state:${body}`).digest('base64url');

/** The installation that may be used right now, with its token. */
async function active(organizationId: string) {
  const rows = await prisma.integrationConnection.findMany({
    where: { organizationId, kind: 'slack', status: 'active' },
    select: { id: true },
  });
  for (const { id } of rows) {
    const found = await integrations.usableConnection(organizationId, id);
    if (found?.secret) return { ...found, secret: found.secret };
  }
  return null;
}

export async function status(ctx: OrgContext) {
  const connection = await active(ctx.organization.id);
  return {
    configured: slackConfigured(),
    team: connection ? String(connection.config.team ?? 'Slack') : null,
  };
}

export async function installUrl(ctx: OrgContext) {
  requireSlack();
  const setting = await prisma.integrationSetting.findUnique({
    where: { organizationId_kind: { organizationId: ctx.organization.id, kind: 'slack' } },
  });
  if (!setting?.enabled) throw new AppError(409, 'INTEGRATION_OFF', 'Turn Slack on first');
  // Ties the redirect back to the workspace and person who started it.
  const body = Buffer.from(
    JSON.stringify({ o: ctx.organization.id, m: ctx.membership.id, e: Date.now() + 15 * 60_000 }),
  ).toString('base64url');
  const url = new URL('https://slack.com/oauth/v2/authorize');
  url.search = new URLSearchParams({
    client_id: env.SLACK_CLIENT_ID!,
    scope: SCOPES.join(','),
    redirect_uri: redirectUri(),
    state: `${body}.${sign(body)}`,
  }).toString();
  return { url: url.toString() };
}

function checkState(ctx: OrgContext, state: string) {
  const bad = () =>
    new AppError(400, 'BAD_STATE', 'That link has expired. Start again from Integrations');
  const [body, signature] = state.split('.');
  if (!body || !signature) throw bad();
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw bad();
  const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
    o: string;
    m: string;
    e: number;
  };
  if (data.o !== ctx.organization.id || data.m !== ctx.membership.id || data.e < Date.now()) {
    throw bad();
  }
}

export async function connect(ctx: OrgContext, input: { code: string; state: string }) {
  checkState(ctx, input.state);
  const organizationId = ctx.organization.id;
  const { token, teamId, team } = await slack.exchange(input.code);
  const before = await prisma.integrationConnection.findMany({
    where: { organizationId, kind: 'slack' },
  });
  const connection = await integrations.createConnection(ctx, {
    kind: 'slack',
    config: { teamId, team },
    secret: token,
  });
  // The same Slack workspace keeps its channel choices; then older connections go.
  const same = before.filter((c) => JSON.stringify(c.config).includes(teamId)).map((c) => c.id);
  await prisma.slackChannelLink.updateMany({
    where: { organizationId, connectionId: { in: same } },
    data: { connectionId: connection.id, lastError: null },
  });
  await prisma.integrationConnection.deleteMany({
    where: { organizationId, kind: 'slack', id: { not: connection.id } },
  });
  return status(ctx);
}

async function loadProject(ctx: OrgContext, projectId: string) {
  const project = await prisma.project.findFirst({
    where: {
      AND: [
        { id: projectId, organizationId: ctx.organization.id },
        visibleProjects(ctx.membership.role, ctx.membership.id),
      ],
    },
    select: { id: true, ownerId: true, managerId: true, visibility: true },
  });
  if (!project) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  const manages = canManageIntegrations(ctx.membership.role) || issues.runsProject(ctx, project);
  return { project, manages };
}

export async function projectChannel(ctx: OrgContext, projectId: string) {
  const { project, manages } = await loadProject(ctx, projectId);
  const connection = await active(ctx.organization.id);
  const link = connection
    ? await prisma.slackChannelLink.findFirst({
        where: { organizationId: ctx.organization.id, projectId },
      })
    : null;
  return {
    active: Boolean(connection),
    canManage: manages,
    isPrivate: project.visibility === 'private',
    link: link && {
      channelId: link.channelId,
      channelName: link.channelName,
      events: readEvents(link.events) as SlackEvent[],
      problem: link.lastError,
    },
    channels: connection && manages ? await slack.channels(connection.secret) : [],
  };
}

export async function setProjectChannel(
  ctx: OrgContext,
  projectId: string,
  input: { channelId: string; events: SlackEvent[] },
) {
  const organizationId = ctx.organization.id;
  const { manages } = await loadProject(ctx, projectId);
  if (!manages) throw forbidden();
  const connection = await active(organizationId);
  if (!connection) throw new AppError(409, 'SLACK_NOT_CONNECTED', 'Connect Slack first');
  const channel = (await slack.channels(connection.secret)).find((c) => c.id === input.channelId);
  if (!channel) throw new AppError(404, 'CHANNEL_NOT_FOUND', 'Channel not found');
  const data = {
    connectionId: connection.id,
    channelId: channel.id,
    channelName: channel.name.slice(0, 100),
    events: input.events,
    lastError: null,
  };
  await prisma.$transaction(async (tx) => {
    await tx.slackChannelLink.upsert({
      where: { projectId },
      create: { organizationId, projectId, ...data },
      update: data,
    });
    await audit.record(tx, {
      organizationId,
      actorId: ctx.user.id,
      action: 'slack.channel_linked',
      resourceType: 'integration',
      resourceId: projectId,
      metadata: { channel: channel.name, events: input.events },
    });
  });
  return projectChannel(ctx, projectId);
}

export async function removeProjectChannel(ctx: OrgContext, projectId: string) {
  const organizationId = ctx.organization.id;
  const { manages } = await loadProject(ctx, projectId);
  if (!manages) throw forbidden();
  await prisma.$transaction(async (tx) => {
    const removed = await tx.slackChannelLink.deleteMany({ where: { organizationId, projectId } });
    if (removed.count === 0) return;
    await audit.record(tx, {
      organizationId,
      actorId: ctx.user.id,
      action: 'slack.channel_unlinked',
      resourceType: 'integration',
      resourceId: projectId,
    });
  });
  return projectChannel(ctx, projectId);
}
