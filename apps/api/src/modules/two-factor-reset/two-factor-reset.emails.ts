import { env } from '../../config/env';
import type { EmailJob } from '../../jobs/queues';
import { layout } from '../../lib/email-template';

const when = (d: Date) => `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/** Sent to the person's registered address. The link is single use; only its hash is stored. */
export function resetRequestedEmail(input: {
  to: string;
  requestedBy: string;
  organizationName: string;
  effectiveAt: Date;
  token: string;
}): EmailJob {
  const url = `${env.WEB_ORIGIN}/two-factor-reset/cancel?token=${encodeURIComponent(input.token)}`;
  return {
    to: input.to,
    subject: 'Two-factor reset requested for your Workhuddle account',
    ...layout(
      'Two-factor reset requested',
      `${input.requestedBy} from ${input.organizationName} asked to reset two-factor authentication on your account. It takes effect on ${when(input.effectiveAt)}. Until then nothing changes and you can sign in as usual.`,
      { label: "This wasn't me, cancel", url },
      'This link works once. After the reset you can sign in with your password alone and turn two-factor on again in your profile. If you asked for this, you do not need to do anything.',
    ),
  };
}

export function resetAppliedEmail(input: { to: string }): EmailJob {
  return {
    to: input.to,
    subject: 'Two-factor authentication was reset on your Workhuddle account',
    ...layout(
      'Two-factor authentication was reset',
      'The reset an owner or admin asked for has taken effect. You were signed out everywhere. Sign in with your password and turn two-factor on again in your profile.',
      { label: 'Sign in', url: `${env.WEB_ORIGIN}/login` },
      'If this was not expected, change your password right away and tell your workspace owner.',
    ),
  };
}
