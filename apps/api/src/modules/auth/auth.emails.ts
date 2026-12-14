import { env } from '../../config/env';
import type { EmailJob } from '../../jobs/queues';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function layout(
  heading: string,
  intro: string,
  action?: { label: string; url: string },
  outro?: string,
) {
  const text = [
    heading,
    '',
    intro,
    action ? `\n${action.label}: ${action.url}` : '',
    outro ? `\n${outro}` : '',
  ]
    .join('\n')
    .trim();
  const html = `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#16201e">
<h1 style="font-size:20px;margin:0 0 16px">${esc(heading)}</h1>
<p style="line-height:1.5">${esc(intro)}</p>
${action ? `<p><a href="${esc(action.url)}" style="display:inline-block;background:#0e6b63;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">${esc(action.label)}</a></p><p style="font-size:13px;color:#5b6b67;word-break:break-all">${esc(action.url)}</p>` : ''}
${outro ? `<p style="font-size:13px;color:#5b6b67;line-height:1.5">${esc(outro)}</p>` : ''}
</div>`;
  return { text, html };
}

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
