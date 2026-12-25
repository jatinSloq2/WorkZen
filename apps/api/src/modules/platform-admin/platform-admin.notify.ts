import { OUTBOX_PLATFORM_ORG_REACTIVATED, OUTBOX_PLATFORM_ORG_SUSPENDED } from '@work/shared';
import { env } from '../../config/env';
import { enqueueEmail } from '../../jobs/queues';
import { layout } from '../../lib/email-template';
import { prisma } from '../../lib/prisma';

/**
 * Tells the workspace's owner that the service staff suspended or reactivated it. Called by the
 * outbox handler (jobs/outbox.ts) for events whose type starts with `platform.`. The event row was
 * written in the same transaction as the change, so the email is sent only for a change that
 * happened. The reason is the one the owner can also read in their workspace audit log.
 */
export async function handlePlatformOutboxEvent(event: { id: string; organizationId: string; type: string }) {
  if (event.type !== OUTBOX_PLATFORM_ORG_SUSPENDED && event.type !== OUTBOX_PLATFORM_ORG_REACTIVATED) return;
  const org = await prisma.organization.findUnique({
    where: { id: event.organizationId },
    select: { name: true, suspendedReason: true },
  });
  if (!org) return;
  const owners = await prisma.organizationMember.findMany({
    where: { organizationId: event.organizationId, role: 'owner' },
    select: { user: { select: { email: true } } },
  });
  const suspended = event.type === OUTBOX_PLATFORM_ORG_SUSPENDED;
  // The reason of a reactivation is in the audit log; the email only says it is open again.
  const body = suspended
    ? `Your workspace "${org.name}" was suspended by the service staff. Reason: ${org.suspendedReason ?? 'not given'}. Members cannot use it until it is reactivated. Nothing was deleted, and you can still sign in and export your data.`
    : `Your workspace "${org.name}" was reactivated. Members can use it again.`;
  for (const { user } of owners) {
    await enqueueEmail({
      to: user.email,
      subject: suspended ? `Your workspace "${org.name}" was suspended` : `Your workspace "${org.name}" was reactivated`,
      ...layout(
        suspended ? 'Your workspace was suspended' : 'Your workspace was reactivated',
        body,
        { label: 'Open Workhuddle', url: env.WEB_ORIGIN },
        'You get this because you own the workspace. The same entry is in its audit log.',
      ),
    });
  }
}
