import type { SubscriptionDto } from '@work/shared';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as issues from '../issues/issues.service';

/** Whether the caller follows the issue, and how many people do. */
async function state(ctx: OrgContext, issue: Awaited<ReturnType<typeof issues.loadVisible>>) {
  const me = ctx.membership.id;
  const [mine, count] = await Promise.all([
    prisma.issueSubscription.findUnique({ where: { issueId_memberId: { issueId: issue.id, memberId: me } } }),
    prisma.issueSubscription.count({ where: { organizationId: ctx.organization.id, issueId: issue.id } }),
  ]);
  const dto: SubscriptionDto = {
    subscribed: mine !== null,
    implicit: [issue.assigneeId, issue.reporterId, issue.reviewerId].includes(me),
    count,
  };
  return dto;
}

export async function get(ctx: OrgContext, issueRef: string) {
  return state(ctx, await issues.loadVisible(ctx, issueRef));
}

/** Following needs only the right to see the issue, so a viewer can follow what they read. */
export async function subscribe(ctx: OrgContext, issueRef: string) {
  const issue = await issues.loadVisible(ctx, issueRef);
  await prisma.issueSubscription.createMany({
    data: [
      {
        organizationId: ctx.organization.id,
        issueId: issue.id,
        memberId: ctx.membership.id,
        reason: 'manual',
      },
    ],
    skipDuplicates: true,
  });
  return state(ctx, issue);
}

export async function unsubscribe(ctx: OrgContext, issueRef: string) {
  const issue = await issues.loadVisible(ctx, issueRef);
  await prisma.issueSubscription.deleteMany({
    where: { organizationId: ctx.organization.id, issueId: issue.id, memberId: ctx.membership.id },
  });
  return state(ctx, issue);
}
