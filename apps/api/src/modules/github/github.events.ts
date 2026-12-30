/** Incoming GitHub webhooks. Only repositories linked to a project change anything. */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { AppError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { usableConnection, recordUse } from '../integrations/integrations.service';
import { requireGithub } from './github.config';
import { issueKeysIn } from './github.keys';

const repo = z.object({ id: z.number(), full_name: z.string(), private: z.boolean().optional() });
const envelope = z.object({
  action: z.string().optional(),
  installation: z.object({ id: z.number() }),
  repository: repo.optional(),
});
const push = z.object({ ref: z.string(), deleted: z.boolean().optional() });
const pull = z.object({
  pull_request: z.object({
    number: z.number(),
    title: z.string(),
    body: z.string().nullable(),
    state: z.string(),
    draft: z.boolean().optional(),
    merged: z.boolean().optional(),
    // Shown as a link, so nothing but a web address.
    html_url: z.string().url().startsWith('https://'),
    updated_at: z.string(),
    user: z.object({ login: z.string() }),
    head: z.object({ ref: z.string(), repo: z.object({ id: z.number() }).nullable() }),
  }),
});
const repositoriesChanged = z.object({
  repositories_added: z.array(repo).optional(),
  repositories_removed: z.array(repo).optional(),
});

export function validSignature(body: Buffer, header: string | undefined, secret: string) {
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(body).digest('hex')}`);
  const given = Buffer.from(header ?? '');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Issues named by these keys, in projects the repository is linked to. Moved issues keep old keys. */
async function issuesFor(
  organizationId: string,
  projectIds: string[],
  keys: { projectKey: string; number: number }[],
) {
  const ids = new Set<string>();
  for (const { projectKey, number } of keys) {
    const where = { organizationId, deletedAt: null, projectId: { in: projectIds } };
    const direct = await prisma.issue.findFirst({
      where: { ...where, number, project: { key: projectKey } },
      select: { id: true },
    });
    if (direct) {
      ids.add(direct.id);
      continue;
    }
    const alias = await prisma.issueKeyAlias.findUnique({
      where: { organizationId_projectKey_number: { organizationId, projectKey, number } },
    });
    if (!alias) continue;
    const moved = await prisma.issue.findFirst({
      where: { ...where, id: alias.issueId },
      select: { id: true },
    });
    if (moved) ids.add(moved.id);
  }
  return [...ids];
}

async function linkedRepository(organizationId: string, githubId: number) {
  const repository = await prisma.githubRepository.findUnique({
    where: { organizationId_githubId: { organizationId, githubId: BigInt(githubId) } },
    include: { projects: { select: { projectId: true } } },
  });
  if (!repository || repository.projects.length === 0) return null;
  return { id: repository.id, projectIds: repository.projects.map((p) => p.projectId) };
}

async function onPush(organizationId: string, githubId: number, payload: unknown) {
  const { ref, deleted } = push.parse(payload);
  if (!ref.startsWith('refs/heads/')) return;
  const name = ref.slice('refs/heads/'.length).slice(0, 200);
  const linked = await linkedRepository(organizationId, githubId);
  if (!linked) return;
  if (deleted) {
    await prisma.issueBranch.deleteMany({
      where: { organizationId, repositoryId: linked.id, name },
    });
    return;
  }
  const issues = await issuesFor(organizationId, linked.projectIds, issueKeysIn(name));
  await prisma.issueBranch.createMany({
    data: issues.map((issueId) => ({
      organizationId,
      issueId,
      repositoryId: linked.id,
      name,
      source: 'automatic' as const,
    })),
    skipDuplicates: true,
  });
}

async function onPullRequest(organizationId: string, githubId: number, payload: unknown) {
  const { pull_request: pr } = pull.parse(payload);
  const linked = await linkedRepository(organizationId, githubId);
  if (!linked) return;
  const changedAt = new Date(pr.updated_at);
  const same = { organizationId, repositoryId: linked.id, number: pr.number };

  // Deliveries can arrive out of order; an older one changes nothing.
  const newer = await prisma.issuePullRequest.findFirst({
    where: { ...same, changedAt: { gt: changedAt } },
    select: { id: true },
  });
  if (newer) return;

  // A fork's branch may share a name with ours, so only this repository's branches count.
  const branch = pr.head.repo?.id === githubId ? pr.head.ref : null;
  const byBranch = branch
    ? await prisma.issueBranch.findMany({
        where: { organizationId, repositoryId: linked.id, name: branch.slice(0, 200) },
        select: { issueId: true },
      })
    : [];
  const issues = [
    ...new Set([
      ...(await issuesFor(organizationId, linked.projectIds, issueKeysIn(pr.title, pr.body, branch))),
      ...byBranch.map((b) => b.issueId),
    ]),
  ];
  const data = {
    title: pr.title.slice(0, 300),
    authorLogin: pr.user.login.slice(0, 100),
    state: pr.merged
      ? ('merged' as const)
      : pr.state === 'closed'
        ? ('closed' as const)
        : pr.draft
          ? ('draft' as const)
          : ('open' as const),
    url: pr.html_url.slice(0, 500),
    changedAt,
  };
  await prisma.$transaction([
    prisma.issuePullRequest.deleteMany({ where: { ...same, issueId: { notIn: issues } } }),
    ...issues.map((issueId) =>
      prisma.issuePullRequest.upsert({
        where: {
          issueId_repositoryId_number: { issueId, repositoryId: linked.id, number: pr.number },
        },
        create: { ...same, issueId, ...data },
        update: data,
      }),
    ),
  ]);
}

export async function handleGithubEvent(event: string, deliveryId: string, raw: unknown) {
  const head = envelope.safeParse(raw);
  if (!head.success) return 'ignored';
  const installation = await prisma.githubInstallation.findUnique({
    where: { installationId: BigInt(head.data.installation.id) },
  });
  if (!installation) return 'ignored';
  const { organizationId } = installation;

  // Removing the app is honoured even while the workspace is suspended or GitHub is off.
  if (event === 'installation' && head.data.action === 'deleted') {
    await prisma.$transaction([
      prisma.githubInstallation.deleteMany({ where: { id: installation.id, organizationId } }),
      prisma.integrationConnection.updateMany({
        where: { id: installation.connectionId, organizationId },
        data: { status: 'disabled', secret: null },
      }),
    ]);
    return 'done';
  }
  if (!(await usableConnection(organizationId, installation.connectionId))) return 'ignored';

  const seen = await prisma.githubWebhookDelivery.createMany({
    data: [{ deliveryId, organizationId }],
    skipDuplicates: true,
  });
  if (seen.count === 0) return 'duplicate';

  try {
    const githubId = head.data.repository?.id;
    if (event === 'push' && githubId) await onPush(organizationId, githubId, raw);
    else if (event === 'pull_request' && githubId) {
      await onPullRequest(organizationId, githubId, raw);
    } else if (event === 'installation_repositories') {
      const changes = repositoriesChanged.parse(raw);
      await prisma.githubRepository.createMany({
        data: (changes.repositories_added ?? []).map((r) => ({
          organizationId,
          installationRowId: installation.id,
          githubId: BigInt(r.id),
          fullName: r.full_name,
          private: r.private ?? true,
        })),
        skipDuplicates: true,
      });
      await prisma.githubRepository.deleteMany({
        where: {
          organizationId,
          githubId: { in: (changes.repositories_removed ?? []).map((r) => BigInt(r.id)) },
        },
      });
    }
    await recordUse(organizationId, installation.connectionId);
  } catch (err) {
    // So that GitHub's redelivery is processed, not taken for a duplicate.
    await prisma.githubWebhookDelivery.deleteMany({ where: { deliveryId, organizationId } });
    throw err;
  }
  return 'done';
}

/** Mounted before the JSON parser and CSRF check: the signature covers the raw bytes. */
export const githubWebhook: RequestHandler = async (req, res) => {
  const { webhookSecret } = requireGithub();
  const body = req.body as Buffer;
  if (
    !Buffer.isBuffer(body) ||
    !validSignature(body, req.get('x-hub-signature-256'), webhookSecret)
  ) {
    throw new AppError(401, 'BAD_SIGNATURE', 'Signature check failed');
  }
  let payload: unknown;
  try {
    payload = JSON.parse(body.toString('utf8'));
  } catch {
    throw new AppError(400, 'BAD_PAYLOAD', 'Not JSON. Set the webhook content type to JSON');
  }
  const result = await handleGithubEvent(
    req.get('x-github-event') ?? '',
    (req.get('x-github-delivery') ?? '').slice(0, 64),
    payload,
  );
  res.status(202).json({ success: true, data: { result } });
};
