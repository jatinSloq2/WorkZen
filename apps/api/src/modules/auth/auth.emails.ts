import { env } from '../../config/env';
import type { EmailJob } from '../../jobs/queues';
import { layout } from '../../lib/email-template';

export function verificationEmail(to: string, name: string, token: string): EmailJob {
  const url = `${env.WEB_ORIGIN}/verify-email?token=${encodeURIComponent(token)}`;
  return {
    to,
    subject: 'Confirm your email address',
    ...layout(
      `Welcome, ${name}`,
      'Confirm your email address to finish creating your account.',
      { label: 'Confirm email', url },
      'This link works once and expires in 24 hours. If you did not create an account, ignore this email.',
    ),
  };
}

export function passwordResetEmail(to: string, name: string, token: string): EmailJob {
  const url = `${env.WEB_ORIGIN}/reset-password?token=${encodeURIComponent(token)}`;
  return {
    to,
    subject: 'Reset your password',
    ...layout(
      `Hi ${name}`,
      'Use the link below to choose a new password.',
      { label: 'Reset password', url },
      'This link works once and expires in 1 hour. If you did not ask for this, ignore this email; your password has not changed.',
    ),
  };
}

export function accountExistsEmail(to: string, name: string): EmailJob {
  return {
    to,
    subject: 'You already have an account',
    ...layout(
      `Hi ${name}`,
      'Someone tried to create an account with this email address, but you already have one.',
      { label: 'Sign in', url: `${env.WEB_ORIGIN}/login` },
      'If this was you, sign in or reset your password from the sign-in page. If not, you can ignore this email.',
    ),
  };
}
