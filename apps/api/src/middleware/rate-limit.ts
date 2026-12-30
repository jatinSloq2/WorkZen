import type { Request, RequestHandler } from 'express';
import { rateLimit, ipKeyGenerator, type Store } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { AppError } from '../lib/errors';
import { getRedis } from '../lib/redis';

export type RateLimitSettings = { enabled: boolean; store: 'memory' | 'redis' };

type LimiterOptions = {
  name: string;
  windowMs: number;
  limit: number;
  /** Extra key part, e.g. the email in the body, so one address cannot be hammered from many IPs. */
  keyBy?: (req: Request) => string;
  /** Count per signed-in person, whatever their address. Needs `keyBy` to return their id. */
  perPerson?: boolean;
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const bodyEmail = (req: Request) =>
  String(req.body?.email ?? '')
    .toLowerCase()
    .slice(0, 255);

export function createLimiters(settings: RateLimitSettings) {
  const make = (o: LimiterOptions): RequestHandler => {
    if (!settings.enabled) return (_req, _res, next) => next();
    const store: Store | undefined =
      settings.store === 'redis'
        ? new RedisStore({
            prefix: `rl:${o.name}:`,
            sendCommand: (...args: string[]) =>
              getRedis().call(args[0]!, ...args.slice(1)) as never,
          })
        : undefined;
    return rateLimit({
      windowMs: o.windowMs,
      limit: o.limit,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      store,
      keyGenerator: (req) =>
        o.perPerson && o.keyBy
          ? o.keyBy(req)
          : `${ipKeyGenerator(req.ip ?? '')}${o.keyBy ? `|${o.keyBy(req)}` : ''}`,
      handler: (_req, _res, next) =>
        next(
          new AppError(429, 'RATE_LIMITED', 'Too many attempts. Wait a few minutes and try again.'),
        ),
    });
  };

  // Issue and report CSV exports share one allowance.
  const issueExport = make({
    name: 'issue-export',
    windowMs: HOUR,
    limit: 5,
    keyBy: (req) => req.auth?.user.id ?? '',
  });

  return {
    register: make({ name: 'register', windowMs: HOUR, limit: 10 }),
    login: make({ name: 'login', windowMs: 15 * MINUTE, limit: 10, keyBy: bodyEmail }),
    resendVerification: make({ name: 'resend', windowMs: HOUR, limit: 5, keyBy: bodyEmail }),
    forgotPassword: make({ name: 'forgot', windowMs: HOUR, limit: 5, keyBy: bodyEmail }),
    resetPassword: make({ name: 'reset', windowMs: HOUR, limit: 10 }),
    verifyEmail: make({ name: 'verify', windowMs: HOUR, limit: 20 }),
    // Its own allowance: each sign-in is two requests, and an office can share one address.
    google: make({ name: 'google', windowMs: 15 * MINUTE, limit: 60 }),
    // A search reads through messages, so it is counted per person.
    chatSearch: make({
      name: 'chat-search',
      windowMs: MINUTE,
      limit: 40,
      keyBy: (req) => req.auth?.user.id ?? '',
      perPerson: true,
    }),
    changePassword: make({ name: 'change-password', windowMs: HOUR, limit: 10 }),
    createOrganization: make({
      name: 'create-org',
      windowMs: HOUR,
      limit: 10,
      keyBy: (req) => req.auth?.user.id ?? '',
    }),
    invite: make({
      name: 'invite',
      windowMs: HOUR,
      limit: 60,
      keyBy: (req) => String(req.params.orgId ?? ''),
    }),
    previewInvitation: make({ name: 'invite-preview', windowMs: HOUR, limit: 30 }),
    acceptInvitation: make({ name: 'invite-accept', windowMs: HOUR, limit: 20 }),
    // Phase 8B: the no-login unsubscribe link.
    unsubscribe: make({ name: 'unsubscribe', windowMs: HOUR, limit: 30 }),
    // Phase 13B: the no-login "this wasn't me" link of a two-factor reset.
    cancelTwoFactorReset: make({ name: '2fa-reset-cancel', windowMs: HOUR, limit: 30 }),
    // Phase 13A. Per address: a second factor is 6 digits, so guessing has to be slow everywhere.
    // The database also locks a person after repeated wrong codes, whatever their address.
    twoFactorLogin: make({ name: '2fa-login', windowMs: 15 * MINUTE, limit: 30 }),
    twoFactorManage: make({
      name: '2fa-manage',
      windowMs: 15 * MINUTE,
      limit: 20,
      keyBy: (req) => req.auth?.user.id ?? '',
    }),
    dataExport: make({
      name: 'data-export',
      windowMs: 24 * HOUR,
      limit: 3,
      keyBy: (req) => req.auth?.user.id ?? '',
    }),
    // Phase 12B-1: a few issue exports an hour per person. An export is a long read.
    issueExport,
    reportExport: issueExport,
    reportView: make({
      name: 'report-view',
      windowMs: 5 * MINUTE,
      limit: 60,
      keyBy: (req) => req.auth?.user.id ?? '',
    }),
    // Phase C1: chat messages and edits.
    chatPost: make({
      name: 'chat-post',
      windowMs: MINUTE,
      limit: 30,
      keyBy: (req) => req.auth?.user.id ?? '',
      perPerson: true,
    }),
    recurringRunNow: make({
      name: 'recurring-run-now',
      windowMs: HOUR,
      limit: 20,
      keyBy: (req) => req.auth?.user.id ?? '',
    }),
    // Phase 12B-2a: CSV import. An upload stores a file; a check reads and validates all of it.
    importUpload: make({
      name: 'import-upload',
      windowMs: HOUR,
      limit: 20,
      keyBy: (req) => req.auth?.user.id ?? '',
    }),
    importPreview: make({
      name: 'import-preview',
      windowMs: HOUR,
      limit: 60,
      keyBy: (req) => req.auth?.user.id ?? '',
    }),
    // Phase 12B-2b: starting a run is the heavy step.
    importConfirm: make({
      name: 'import-confirm',
      windowMs: HOUR,
      limit: 20,
      keyBy: (req) => req.auth?.user.id ?? '',
    }),
    // Platform admin: per staff member, across every platform endpoint (the gate sets req.auth first).
    platformAdmin: make({
      name: 'platform-admin',
      windowMs: MINUTE,
      limit: 120,
      keyBy: (req) => req.auth?.user.id ?? '',
    }),
  };
}

export type Limiters = ReturnType<typeof createLimiters>;
