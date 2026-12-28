import { createHmac, timingSafeEqual } from 'node:crypto';
import { can, issueKey } from '@work/shared';
import { AppError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import { canManageIntegrations, forbidden } from '../integrations/integrations.permissions';
import * as integrations from '../integrations/integrations.service';
import * as issues from '../issues/issues.service';
import { visibleProjects } from '../projects/projects.repository';
import { github } from './github.client';
import { githubConfig, requireGithub } from './github.config';
import { suggestedBranch } from './github.keys';

const STATE_MS = 15 * 60_000;

// ---------- Connecting ----------

const signState = (body: string) =>
  createHmac('sha256', requireGithub().stateKey).update(`github-state:${body}`).digest('base64url');

/** Ties GitHub's redirect back to the workspace and person who started it. */
function makeState(ctx: OrgContext) {
  const body = Buffer.from(
    JSON.stringify({ o: ctx.organization.id, m: ctx.membership.id, e: Date.now() + STATE_MS }),
  ).toString('base64url');
  return `${body}.${signState(body)}`;
}

function checkState(ctx: OrgContext, state: string) {
  const bad = () =>
    new AppError(400, 'BAD_STATE', 'That link has expired. Start again from Integrations');
  const [body, signature] = state.split('.');
  if (!body || !signature) throw bad();
  const expected = Buffer.from(signState(body));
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

/** The installation, if its connection may be used right now. */
async function active(organizationId: string) {
  const rows = await prisma.githubInstallation.findMany({ where: { organizationId } });
  for (const row of rows) {
    if (await integrations.usableConnection(organizationId, row.connectionId)) return row;
  }
  return null;
}

/**
 * Makes our list match GitHub's. A few bulk statements and no transaction: one write per
 * repository inside a transaction timed out on a slow database. A run that stops half way is
 * put right by the next one.
 */
async function syncRepositories(organizationId: string, rowId: string, installationId: bigint) {
  const found = await github.repositories(Number(installationId));
  await prisma.githubRepository.deleteMany({
    where: {
      organizationId,
      installationRowId: rowId,
      githubId: { notIn: found.map((r) => BigInt(r.id)) },
    },
  });
  const known = new Map(
    (await prisma.githubRepository.findMany({ where: { organizationId } })).map((r) => [
      r.githubId,
      r,
    ]),
  );
  await prisma.githubRepository.createMany({
    data: found
      .filter((r) => !known.has(BigInt(r.id)))
      .map((r) => ({
        organizationId,
        installationRowId: rowId,
        githubId: BigInt(r.id),
        fullName: r.fullName,
        private: r.private,
      })),
    skipDuplicates: true,
  });
  // Only what was renamed, changed visibility or moved to this installation.
  for (const r of found) {
    const old = known.get(BigInt(r.id));
    if (
      !old ||
      (old.fullName === r.fullName && old.private === r.private && old.installationRowId === rowId)
    ) {
      continue;
    }
    await prisma.githubRepository.updateMany({
      where: { id: old.id, organizationId },
      data: { fullName: r.fullName, private: r.private, installationRowId: rowId },
    });
  }
}

export async function status(ctx: OrgContext) {
  const row = await active(ctx.organization.id);
  const repositories = row
    ? await prisma.githubRepository.findMany({
        where: { organizationId: ctx.organization.id, installationRowId: row.id },
        orderBy: { fullName: 'asc' },
      })
    : [];
  return {
    configured: githubConfig() !== null,
    account: row?.accountLogin ?? null,
    repositories: repositories.map((r) => ({ id: r.id, fullName: r.fullName, private: r.private })),
  };
}

export async function installUrl(ctx: OrgContext) {
  const { slug } = requireGithub();
  const setting = await prisma.integrationSetting.findUnique({
    where: { organizationId_kind: { organizationId: ctx.organization.id, kind: 'github' } },
  });
  if (!setting?.enabled) {
    throw new AppError(409, 'INTEGRATION_OFF', 'Turn GitHub on first');
  }
  return {
    url: `https://github.com/apps/${encodeURIComponent(slug)}/installations/new?state=${makeState(ctx)}`,
  };
}

export async function connect(
  ctx: OrgContext,
  input: { code: string; installationId: number; state: string },
) {
  checkState(ctx, input.state);
  const organizationId = ctx.organization.id;
  // Without this, anyone could attach another company's installation by guessing its number.
  const account = await github.installationOfUser(input.code, input.installationId);
  if (!account) throw forbidden();

  const installationId = BigInt(input.installationId);
  const existing = await prisma.githubInstallation.findUnique({ where: { installationId } });
  if (existing && existing.organizationId !== organizationId) {
    throw new AppError(409, 'INSTALLATION_TAKEN', 'Another workspace uses this installation');
  }
  const connection = await integrations.createConnection(ctx, {
    kind: 'github',
    config: { installationId: input.installationId, account },
  });
  const row = existing
    ? await prisma.githubInstallation.update({
        where: { id: existing.id },
        data: { connectionId: connection.id, accountLogin: account },
      })
    : await prisma.githubInstallation.create({
        data: { organizationId, connectionId: connection.id, installationId, accountLogin: account },
      });
  // One GitHub connection per workspace: older ones (and what hung from them) go.
  await prisma.integrationConnection.deleteMany({
    where: { organizationId, kind: 'github', id: { not: connection.id } },
  });
  await syncRepositories(organizationId, row.id, installationId);
  return status(ctx);
}

export async function sync(ctx: OrgContext) {
  const row = await active(ctx.organization.id);
  if (!row) throw new AppError(409, 'GITHUB_NOT_CONNECTED', 'Connect GitHub first');
  await syncRepositories(ctx.organization.id, row.id, row.installationId);
  return status(ctx);
}

// ---------- Projects ----------

async function loadProject(ctx: OrgContext, projectId: string) {
  const project = await prisma.project.findFirst({
    where: {
      AND: [
        { id: projectId, organizationId: ctx.organization.id },
        visibleProjects(ctx.membership.role, ctx.membership.id),
      ],
    },
    select: { id: true, ownerId: true, managerId: true },
  });
  if (!project) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  const manages =
    canManageIntegrations(ctx.membership.role) || issues.runsProject(ctx, project);
  return { project, manages };
}

const linksOf = (organizationId: string, projectId: string) =>
  prisma.projectRepository.findMany({
    where: { organizationId, projectId },
    include: {
      repository: true,
      linkedBy: { select: { user: { select: { name: true } } } },
    },
    orderBy: { createdAt: 'asc' },
  });

export async function projectRepositories(ctx: OrgContext, projectId: string) {
  const organizationId = ctx.organization.id;
  const { manages } = await loadProject(ctx, projectId);
  const row = await active(organizationId);
  if (!row) return { active: false, canManage: manages, linked: [], available: [] };
  const [links, all] = await Promise.all([
    linksOf(organizationId, projectId),
    manages
      ? prisma.githubRepository.findMany({
          where: { organizationId, installationRowId: row.id },
          orderBy: { fullName: 'asc' },
        })
      : [],
  ]);
  const taken = new Set(links.map((l) => l.repositoryId));
  return {
    active: true,
    canManage: manages,
    linked: links.map((l) => ({
      id: l.repositoryId,
      fullName: l.repository.fullName,
      linkedBy: l.linkedBy?.user.name ?? null,
    })),
    available: all.filter((r) => !taken.has(r.id)).map((r) => ({ id: r.id, fullName: r.fullName })),
  };
}

export async function linkRepository(ctx: OrgContext, projectId: string, repositoryId: string) {
  const organizationId = ctx.organization.id;
  const { manages } = await loadProject(ctx, projectId);
  if (!manages) throw forbidden();
  const repository = await prisma.githubRepository.findFirst({
    where: { id: repositoryId, organizationId },
  });
  if (!repository || !(await active(organizationId))) {
    throw new AppError(404, 'REPOSITORY_NOT_FOUND', 'Repository not found');
  }
  await prisma.$transaction(async (tx) => {
    const made = await tx.projectRepository.createMany({
      data: [{ organizationId, projectId, repositoryId, linkedById: ctx.membership.id }],
      skipDuplicates: true,
    });
    if (made.count === 0) return;
    await audit.record(tx, {
      organizationId,
      actorId: ctx.user.id,
      action: 'github.repository_linked',
      resourceType: 'integration',
      resourceId: projectId,
      metadata: { repository: repository.fullName },
    });
  });
  return projectRepositories(ctx, projectId);
}

/** Also forgets the branches and pull requests this repository put on the project's issues. */
export async function unlinkRepository(ctx: OrgContext, projectId: string, repositoryId: string) {
  const organizationId = ctx.organization.id;
  const { manages } = await loadProject(ctx, projectId);
  if (!manages) throw forbidden();
  await prisma.$transaction(async (tx) => {
    const removed = await tx.projectRepository.deleteMany({
      where: { organizationId, projectId, repositoryId },
    });
    if (removed.count === 0) return;
    const where = { organizationId, repositoryId, issue: { projectId } };
    await tx.issueBranch.deleteMany({ where });
    await tx.issuePullRequest.deleteMany({ where });
    await audit.record(tx, {
      organizationId,
      actorId: ctx.user.id,
      action: 'github.repository_unlinked',
      resourceType: 'integration',
      resourceId: projectId,
      metadata: { repositoryId },
    });
  });
  return projectRepositories(ctx, projectId);
}

// ---------- Issues ----------

/** Seen by whoever can see the issue. Only repositories linked to its project now are shown. */
export async function development(ctx: OrgContext, ref: string) {
  const organizationId = ctx.organization.id;
  const issue = await issues.loadVisible(ctx, ref);
  const full = await prisma.issue.findFirstOrThrow({
    where: { id: issue.id, organizationId },
    select: { number: true, title: true, projectId: true, project: { select: { key: true } } },
  });
  const links = (await active(organizationId)) ? await linksOf(organizationId, full.projectId) : [];
  const where = {
    organizationId,
    issueId: issue.id,
    repositoryId: { in: links.map((l) => l.repositoryId) },
  };
  const [branches, pulls] = links.length
    ? await Promise.all([
        prisma.issueBranch.findMany({
          where,
          include: { repository: { select: { fullName: true } } },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.issuePullRequest.findMany({
          where,
          include: { repository: { select: { fullName: true } } },
          orderBy: { changedAt: 'desc' },
        }),
      ])
    : [[], []];
  return {
    available: links.length > 0,
    canEdit: can(ctx.membership.role, 'issues.create'),
    suggestedBranch: suggestedBranch(issueKey(full.project.key, full.number), full.title),
    repositories: links.map((l) => ({ id: l.repositoryId, fullName: l.repository.fullName })),
    branches: branches.map((b) => ({
      id: b.id,
      name: b.name,
      repository: b.repository.fullName,
      source: b.source,
    })),
    pullRequests: pulls.map((p) => ({
      id: p.id,
      number: p.number,
      title: p.title,
      author: p.authorLogin,
      state: p.state,
      url: p.url,
      repository: p.repository.fullName,
    })),
  };
}

/** For picking or adding a branch: edit rights, a visible issue, and a linked repository. */
async function forBranch(ctx: OrgContext, ref: string, repositoryId: string) {
  if (!can(ctx.membership.role, 'issues.create')) throw forbidden();
  const organizationId = ctx.organization.id;
  const issue = await issues.loadVisible(ctx, ref);
  const installation = await active(organizationId);
  const link = await prisma.projectRepository.findFirst({
    where: { organizationId, repositoryId, projectId: issue.project.id },
    include: { repository: true },
  });
  if (!installation || !link) {
    throw new AppError(404, 'REPOSITORY_NOT_FOUND', 'Repository not found');
  }
  const names = () =>
    github.branches(Number(installation.installationId), link.repository.fullName);
  return { organizationId, issue, names };
}

export async function branchNames(ctx: OrgContext, ref: string, repositoryId: string) {
  return (await forBranch(ctx, ref, repositoryId)).names();
}

export async function addBranch(
  ctx: OrgContext,
  ref: string,
  input: { repositoryId: string; name: string },
) {
  const { organizationId, issue, names } = await forBranch(ctx, ref, input.repositoryId);
  if (!(await names()).includes(input.name)) {
    throw new AppError(404, 'BRANCH_NOT_FOUND', 'No branch with that name');
  }
  await prisma.$transaction(async (tx) => {
    const made = await tx.issueBranch.createMany({
      data: [{ organizationId, issueId: issue.id, ...input, source: 'manual' }],
      skipDuplicates: true,
    });
    if (made.count === 0) return;
    await audit.record(tx, {
      organizationId,
      actorId: ctx.user.id,
      action: 'github.branch_linked',
      resourceType: 'issue',
      resourceId: issue.id,
      metadata: { branch: input.name },
    });
  });
  return development(ctx, ref);
}

export async function removeBranch(ctx: OrgContext, ref: string, branchId: string) {
  if (!can(ctx.membership.role, 'issues.create')) throw forbidden();
  const organizationId = ctx.organization.id;
  const issue = await issues.loadVisible(ctx, ref);
  await prisma.$transaction(async (tx) => {
    const removed = await tx.issueBranch.deleteMany({
      where: { id: branchId, organizationId, issueId: issue.id },
    });
    if (removed.count === 0) return;
    await audit.record(tx, {
      organizationId,
      actorId: ctx.user.id,
      action: 'github.branch_unlinked',
      resourceType: 'issue',
      resourceId: issue.id,
    });
  });
  return development(ctx, ref);
}

/** For the board's markers: issues of one project with an open or merged pull request. */
export async function projectPulls(ctx: OrgContext, projectId: string) {
  const organizationId = ctx.organization.id;
  await loadProject(ctx, projectId);
  if (!(await active(organizationId))) return {};
  const links = await linksOf(organizationId, projectId);
  const rows = await prisma.issuePullRequest.findMany({
    where: {
      organizationId,
      repositoryId: { in: links.map((l) => l.repositoryId) },
      state: { in: ['open', 'draft', 'merged'] },
      issue: { projectId, deletedAt: null },
    },
    select: { issueId: true, state: true },
  });
  const marks: Record<string, 'open' | 'merged'> = {};
  for (const r of rows) {
    // An open one matters more than one already merged.
    if (r.state !== 'merged') marks[r.issueId] = 'open';
    else marks[r.issueId] ??= 'merged';
  }
  return marks;
}
