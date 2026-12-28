/**
 * Called by `audit.record`, so every way of changing an issue is covered, inside the change's own
 * transaction. A message holds the key, title, who and what, and a link. Never a description,
 * reason or comment.
 */
import type { Prisma } from '@prisma/client';
import { issueKey } from '@work/shared';
import { env } from '../../config/env';
import { readEvents, type SlackEvent } from './slack.schemas';

type Entry = {
  organizationId: string;
  actorId: string | null;
  action: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
};

const ACTIONS: Record<string, SlackEvent> = {
  'blocker.raised': 'blocker_raised',
  'review.requested': 'review_requested',
  'review.approved': 'review_decided',
  'review.changes_requested': 'review_decided',
  'issue.transitioned': 'done',
  'issue.assigned': 'assigned',
};

/** Slack reads `<`, `>` and `&` as markup. */
const plain = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export async function captureSlack(db: Prisma.TransactionClient, entry: Entry) {
  const event = ACTIONS[entry.action];
  if (!event || !entry.resourceId) return;
  const { organizationId } = entry;
  const issue = await db.issue.findFirst({
    where: { id: entry.resourceId, organizationId },
    select: {
      number: true,
      title: true,
      projectId: true,
      project: { select: { key: true, slackLink: true } },
      status: { select: { category: true, name: true } },
    },
  });
  const link = issue?.project.slackLink;
  if (!issue || !link || !readEvents(link.events).includes(event)) return;
  if (event === 'done' && issue.status.category !== 'done') return;

  const organization = await db.organization.findUnique({
    where: { id: organizationId },
    select: { slug: true },
  });
  if (!organization) return;
  const actor = entry.actorId
    ? await db.user.findUnique({ where: { id: entry.actorId }, select: { name: true } })
    : null;
  const who = plain(actor?.name ?? 'Someone');
  const key = issueKey(issue.project.key, issue.number);
  const url = `${env.WEB_ORIGIN}/w/${organization.slug}/issues/${key}`;
  const m = entry.metadata ?? {};
  const what = {
    blocker_raised: `${who} raised a blocker on`,
    review_requested: `${who} asked for a review of`,
    review_decided:
      entry.action === 'review.approved' ? `${who} approved` : `${who} asked for changes on`,
    done: `${who} moved to ${plain(issue.status.name)}`,
    assigned: `${who} assigned`,
  }[event];
  // The person to mention, if Slack knows their address.
  const target =
    event === 'assigned'
      ? (m.to as { id?: string } | null | undefined)?.id
      : event === 'review_requested'
        ? (m.reviewerId as string | null | undefined)
        : undefined;

  await db.slackMessage.create({
    data: {
      organizationId,
      projectId: issue.projectId,
      text: `${what} <${url}|${key}> ${plain(issue.title)}`.slice(0, 1000),
      targetMemberId: target ?? null,
    },
  });
}
