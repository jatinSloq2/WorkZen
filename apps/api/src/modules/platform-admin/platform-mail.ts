import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { env } from '../../config/env';
import { AppError } from '../../lib/errors';
import { ok } from '../../lib/http';
import { logger } from '../../lib/logger';
import { GMAIL_ACCOUNT_ID, sendMail } from '../../lib/mailer';
import { prisma } from '../../lib/prisma';
import { encryptSecret } from '../../lib/secret-box';
import { staffOf } from './platform-admin.gate';
import { writeAudit } from './platform-admin.repository';

const SCOPE = 'openid email https://www.googleapis.com/auth/gmail.send';
const STATE_TTL_MS = 10 * 60_000;
const redirectUri = () => `${env.WEB_ORIGIN}/api/v1/platform-admin/mail/callback`;
const configured = () => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

// The state ties Google's answer to the staff session that asked, so nobody can attach a mailbox
// by sending a staff member a callback link.
const sign = (value: string) =>
  createHmac('sha256', env.TWO_FACTOR_ENCRYPTION_KEY).update(`gmail-state:${value}`).digest('base64url');
const makeState = (sessionId: string) => {
  const expires = String(Date.now() + STATE_TTL_MS);
  return `${expires}.${sign(`${sessionId}.${expires}`)}`;
};
const validState = (state: string, sessionId: string) => {
  const [expires = '', mac = ''] = state.split('.');
  const want = Buffer.from(sign(`${sessionId}.${expires}`));
  const got = Buffer.from(mac);
  return got.length === want.length && timingSafeEqual(got, want) && Number(expires) > Date.now();
};

const audit = (req: Request, action: string) => {
  const { user } = staffOf(req);
  return writeAudit(prisma, { staffUserId: user.id, staffEmail: user.email, action, ip: req.ip });
};

export const status = async (_req: Request, res: Response) => {
  const account = await prisma.platformMailAccount.findUnique({ where: { id: GMAIL_ACCOUNT_ID } });
  ok(res, {
    configured: configured(),
    redirectUri: redirectUri(),
    email: account?.email ?? null,
    connectedBy: account?.connectedByEmail ?? null,
  });
};

export const connect = async (req: Request, res: Response) => {
  if (!configured()) {
    throw new AppError(409, 'GOOGLE_NOT_CONFIGURED', 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the API first');
  }
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    state: makeState(staffOf(req).session.id),
  }).toString();
  ok(res, { url: url.toString() });
};

export const callback = async (req: Request, res: Response) => {
  const done = (result: string) => res.redirect(`${env.WEB_ORIGIN}/platform/email?result=${result}`);
  const { code, state } = req.query;
  if (typeof code !== 'string' || typeof state !== 'string') return done('cancelled');
  if (!configured() || !validState(state, staffOf(req).session.id)) return done('expired');

  const reply = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      code,
      redirect_uri: redirectUri(),
      grant_type: 'authorization_code',
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const token = (await reply.json().catch(() => ({}))) as {
    refresh_token?: string;
    id_token?: string;
    scope?: string;
  };
  if (!reply.ok || !token.refresh_token || !token.id_token) return done('failed');
  // Google lets the person untick a permission.
  if (!token.scope?.includes('/auth/gmail.send')) return done('noscope');

  // The id token came straight from Google over TLS in the exchange above.
  const claims = JSON.parse(Buffer.from(token.id_token.split('.')[1]!, 'base64url').toString()) as { email?: string };
  if (!claims.email) return done('failed');

  const data = {
    email: claims.email,
    refreshTokenEnc: encryptSecret(token.refresh_token, GMAIL_ACCOUNT_ID),
    connectedByEmail: staffOf(req).user.email,
  };
  await prisma.platformMailAccount.upsert({
    where: { id: GMAIL_ACCOUNT_ID },
    create: { id: GMAIL_ACCOUNT_ID, ...data },
    update: data,
  });
  await audit(req, 'mail.connected');
  done('connected');
};

export const disconnect = async (req: Request, res: Response) => {
  await prisma.platformMailAccount.deleteMany({ where: { id: GMAIL_ACCOUNT_ID } });
  await audit(req, 'mail.disconnected');
  ok(res, {});
};

/** Sends one message to the signed-in staff member, so the setup can be checked. */
export const test = async (req: Request, res: Response) => {
  try {
    await sendMail({ to: staffOf(req).user.email, subject: 'Workhuddle test email', text: 'Platform email is working.' });
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'Test email failed');
    throw new AppError(502, 'MAIL_FAILED', (err as Error).message);
  }
  ok(res, {});
};
