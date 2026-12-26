import { env } from '../../config/env';
import { enqueueEmail } from '../../jobs/queues';
import { layout } from '../../lib/email-template';
import { prisma } from '../../lib/prisma';

const LABELS: Record<string, string> = {
  slack: 'Slack',
  github: 'GitHub',
  google: 'Google',
  email_in: 'Email-in',
  api_key: 'API keys',
  webhook: 'Webhooks',
};

/** Tells the owner which connections stopped because the person who made them left. */
export async function handleIntegrationsDisabled(event: { organizationId: string; payload: unknown }) {
  const { memberName, kinds } = (
    typeof event.payload === 'string' ? JSON.parse(event.payload) : event.payload
  ) as { memberName: string; kinds: string[] };
  const org = await prisma.organization.findUnique({
    where: { id: event.organizationId },
    select: { name: true },
  });
  if (!org) return;
  const owners = await prisma.organizationMember.findMany({
    where: { organizationId: event.organizationId, role: 'owner' },
    select: { user: { select: { email: true } } },
  });
  const list = kinds.map((k) => LABELS[k] ?? k).join(', ');
  const body = `${memberName} is no longer in "${org.name}", so the connections they made were turned off: ${list}. Connect them again if the workspace still needs them.`;
  for (const { user } of owners) {
    await enqueueEmail({
      to: user.email,
      subject: `Integrations turned off in "${org.name}"`,
      ...layout(
        'Integrations turned off',
        body,
        { label: 'Open Workhuddle', url: env.WEB_ORIGIN },
        'You get this because you own the workspace. The same entry is in its audit log.',
      ),
    });
  }
}
