import { createHash } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { generateToken, hashToken } from '../../lib/crypto';
import { enqueueEmail } from '../../jobs/queues';
import { AppError } from '../../lib/errors';
import { layout } from '../../lib/email-template';
import { ok } from '../../lib/http';
import { logger } from '../../lib/logger';
import { hashPassword } from '../../lib/password';
import { prisma } from '../../lib/prisma';
import type { Limiters } from '../../middleware/rate-limit';
import { validateBody } from '../../middleware/validate';
import * as twoFactor from '../two-factor/two-factor.service';
import { google, redirectUri, type GoogleProfile } from './google.client';
import { startSession } from './session.service';

const COOKIE = 'google_signin';
const PROVIDER = 'google';
const enabled = () => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
const safeNext = (next: unknown) =>
  typeof next === 'string' && /^\/(?![/\\])[\w\-./?=&%]*$/.test(next) ? next : '/';
const web = (path: string) => `${env.WEB_ORIGIN}${path}`;
const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: env.COOKIE_SECURE,
  path: '/',
});

function start(req: Request, res: Response) {
  if (!enabled()) return res.redirect(web('/login?google=off'));
  const flow = {
    state: generateToken(),
    nonce: generateToken(),
    verifier: generateToken(),
    next: safeNext(req.query.next),
  };
  res.cookie(COOKIE, JSON.stringify(flow), { ...cookieOptions(), maxAge: 10 * 60_000 });
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: 'openid email profile',
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return res.redirect(url.toString());
}

/** Signs in exactly as a password does: a person with two-factor on still gets the code step. */
async function signIn(userId: string, req: Request, res: Response, next: string) {
  if (await twoFactor.isEnabled(userId)) {
    const challenge = await twoFactor.createChallenge(userId);
    // In the fragment, which is never sent to a server or written to a log.
    const hash = new URLSearchParams({
      challenge: challenge.challengeToken,
      expiresAt: challenge.expiresAt,
    });
    return res.redirect(web(`/login?next=${encodeURIComponent(next)}#${hash.toString()}`));
  }
  await prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
  await startSession(userId, req, res);
  return res.redirect(web(next));
}

/** An account with this address exists: its owner confirms by email before Google is linked. */
async function askToLink(user: { id: string; email: string; name: string }, profile: GoogleProfile) {
  const token = generateToken();
  await prisma.externalLinkToken.deleteMany({ where: { userId: user.id, provider: PROVIDER } });
  await prisma.externalLinkToken.create({
    data: {
      tokenHash: hashToken(token),
      userId: user.id,
      provider: PROVIDER,
      subject: profile.subject,
      email: profile.email,
      expiresAt: new Date(Date.now() + 60 * 60_000),
    },
  });
  await enqueueEmail({
    to: user.email,
    subject: 'Link Google to your account',
    ...layout(
      `Hello, ${user.name}`,
      'Someone signed in with Google using this address. Confirm to link Google to your account.',
      { label: 'Link Google', url: web(`/link-google#token=${token}`) },
      'This link works once and expires in an hour. If this was not you, ignore this email.',
    ),
  });
}

async function findOrCreate(profile: GoogleProfile) {
  const identity = await prisma.externalIdentity.findUnique({
    where: { provider_subject: { provider: PROVIDER, subject: profile.subject } },
  });
  if (identity) return { userId: identity.userId };
  const existing = await prisma.user.findUnique({ where: { email: profile.email } });
  if (existing) {
    await askToLink(existing, profile);
    return null;
  }
  // A password nobody knows; "Forgot password" sets a real one if they ever want it.
  const passwordHash = await hashPassword(generateToken());
  const user = await prisma.user.create({
    data: {
      email: profile.email,
      name: profile.name,
      passwordHash,
      emailVerifiedAt: new Date(),
      externalIdentities: {
        create: { provider: PROVIDER, subject: profile.subject, email: profile.email },
      },
    },
  });
  return { userId: user.id };
}

async function callback(req: Request, res: Response) {
  const raw = req.cookies?.[COOKIE] as string | undefined;
  res.clearCookie(COOKIE, cookieOptions());
  try {
    const flow = JSON.parse(raw ?? '') as {
      state: string;
      nonce: string;
      verifier: string;
      next: string;
    };
    const { code, state } = req.query;
    if (!enabled() || typeof code !== 'string' || state !== flow.state) throw new Error('state');
    const found = await findOrCreate(await google.profile(code, flow.verifier, flow.nonce));
    if (!found) return res.redirect(web('/login?google=confirm'));
    return await signIn(found.userId, req, res, safeNext(flow.next));
  } catch (err) {
    logger.info({ err: (err as Error).message }, 'Google sign-in failed');
    return res.redirect(web('/login?google=failed'));
  }
}

/** Reading the email proves control of the account. It links only; it signs nobody in. */
async function confirm(req: Request, res: Response) {
  const tokenHash = hashToken((req.body as { token: string }).token);
  const record = await prisma.externalLinkToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });
  const invalid = () => new AppError(400, 'INVALID_LINK', 'That link is not valid any more');
  if (!record || record.expiresAt <= new Date()) throw invalid();
  // An address never confirmed may have been registered by someone else: their password goes.
  const takeOver = record.user.emailVerifiedAt
    ? null
    : await hashPassword(generateToken());
  await prisma.$transaction(async (tx) => {
    const used = await tx.externalLinkToken.deleteMany({ where: { tokenHash } });
    if (used.count !== 1) throw invalid();
    await tx.externalIdentity.deleteMany({
      where: { userId: record.userId, provider: record.provider },
    });
    await tx.externalIdentity.create({
      data: {
        userId: record.userId,
        provider: record.provider,
        subject: record.subject,
        email: record.email,
      },
    });
    if (takeOver) {
      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash: takeOver, emailVerifiedAt: new Date() },
      });
      await tx.session.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  });
  ok(res, { linked: true });
}

/** Mounted at /auth/google. */
export function createGoogleRouter(limit: Limiters) {
  const r = Router();
  r.get('/status', (_req, res) => ok(res, { enabled: enabled() }));
  r.get('/start', limit.verifyEmail, start);
  r.get('/callback', limit.verifyEmail, callback);
  r.post(
    '/confirm',
    limit.verifyEmail,
    validateBody(z.object({ token: z.string().min(1).max(200) }).strict()),
    confirm,
  );
  return r;
}
