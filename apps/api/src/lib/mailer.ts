import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer';
import type Mail from 'nodemailer/lib/mailer';
import { env } from '../config/env';
import { prisma } from './prisma';
import { decryptSecret } from './secret-box';

/**
 * Sends platform email. When platform staff have connected a Google account, mail goes through the
 * Gmail API over HTTPS (works on hosts that block SMTP ports). Otherwise it goes through SMTP.
 */

export const GMAIL_ACCOUNT_ID = 'gmail';
const TIMEOUT_MS = 15_000;

let smtp: ReturnType<typeof nodemailer.createTransport> | undefined;
const smtpTransport = () =>
  (smtp ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  }));

async function accessToken(refreshToken: string): Promise<string> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string };
  if (!res.ok || !body.access_token) {
    throw new Error(`Google refused the mail token (${body.error ?? res.status}). Reconnect Gmail in the platform area`);
  }
  return body.access_token;
}

/** The address in "Name <address>", or the whole value. Only the name of EMAIL_FROM is kept for Gmail. */
const displayName = (from: string) => /^\s*"?([^"<]*?)"?\s*</.exec(from)?.[1] ?? '';

export async function sendMail(mail: Omit<Mail.Options, 'from'>): Promise<void> {
  const account =
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? await prisma.platformMailAccount.findUnique({ where: { id: GMAIL_ACCOUNT_ID } })
      : null;
  if (!account) {
    await smtpTransport().sendMail({ from: env.EMAIL_FROM, ...mail });
    return;
  }
  const token = await accessToken(decryptSecret(account.refreshTokenEnc, GMAIL_ACCOUNT_ID));
  const from = { name: displayName(env.EMAIL_FROM), address: account.email };
  const message = await new MailComposer({ ...mail, from }).compile().build();
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ raw: message.toString('base64url') }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Gmail refused the message (${res.status})`);
}
