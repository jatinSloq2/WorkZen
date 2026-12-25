import { env } from '../../config/env';
import type { EmailJob } from '../../jobs/queues';
import { layout } from '../../lib/email-template';
import { ROLE_LABELS, type Role } from '@work/shared';

export function invitationEmail(input: {
  to: string;
  inviterName: string | null;
  organizationName: string;
  role: Role;
  token: string;
}): EmailJob {
  const url = `${env.WEB_ORIGIN}/invitations/accept?token=${encodeURIComponent(input.token)}`;
  const who = input.inviterName ?? 'Someone';
  return {
    to: input.to,
    subject: `Join ${input.organizationName} on Workhuddle`,
    ...layout(
      `Join ${input.organizationName}`,
      `${who} invited you to join ${input.organizationName} as ${ROLE_LABELS[input.role]}.`,
      { label: 'Accept invitation', url },
      'This link works once and expires in 7 days. Sign in or create an account with this email address to accept. If you were not expecting it, ignore this email.',
    ),
  };
}
