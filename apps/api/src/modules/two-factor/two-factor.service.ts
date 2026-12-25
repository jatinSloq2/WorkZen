import type { Request, Response } from 'express';
import type { User } from '@prisma/client';
import {
  TWO_FACTOR_CHALLENGE_TTL_SECONDS,
  TWO_FACTOR_LOCK_MINUTES,
  TWO_FACTOR_MAX_ATTEMPTS,
  type RecoveryCodesDto,
  type RegenerateRecoveryCodesInput,
  type TwoFactorChallengeDto,
  type TwoFactorConfirmInput,
  type TwoFactorDisableInput,
  type TwoFactorEnrollInput,
  type TwoFactorEnrollmentDto,
  type TwoFactorLoginInput,
  type TwoFactorStatusDto,
} from '@work/shared';
import { clock } from '../../lib/clock';
import { generateToken, hashToken } from '../../lib/crypto';
import { AppError, fieldError, isUniqueViolation } from '../../lib/errors';
import { verifyPassword } from '../../lib/password';
import { prisma } from '../../lib/prisma';
import {
  generateRecoveryCodes,
  looksLikeRecoveryCode,
  normalizeRecoveryCode,
} from '../../lib/recovery-codes';
import { decryptSecret, encryptSecret, hashRecoveryCode } from '../../lib/secret-box';
import { generateTotpSecret, otpauthUri, verifyTotp } from '../../lib/totp';
import { recordSecurityEvent } from '../audit/security-events';
import * as authRepo from '../auth/auth.repository';
import { startSession } from '../auth/session.service';
import { cancelOnSignIn as cancelResetOnSignIn } from '../two-factor-reset/two-factor-reset.service';
import * as repo from './two-factor.repository';

const ISSUER = 'Workhuddle';

type Secret = NonNullable<Awaited<ReturnType<typeof repo.findSecret>>>;

const invalidChallenge = () =>
  new AppError(401, 'INVALID_CHALLENGE', 'Your sign-in timed out. Enter your password again.');

const locked = () =>
  new AppError(
    429,
    'TWO_FACTOR_LOCKED',
    `Too many wrong codes. Try again in ${TWO_FACTOR_LOCK_MINUTES} minutes.`,
  );

const wrongPassword = () =>
  fieldError(400, 'INVALID_PASSWORD', 'password', 'Your password is incorrect');

export async function isEnabled(userId: string): Promise<boolean> {
  const secret = await repo.findSecret(userId);
  return Boolean(secret?.confirmedAt);
}

export async function status(userId: string): Promise<TwoFactorStatusDto> {
  const secret = await repo.findSecret(userId);
  const enabled = Boolean(secret?.confirmedAt);
  return {
    enabled,
    pending: Boolean(secret) && !enabled,
    enabledAt: secret?.confirmedAt?.toISOString() ?? null,
    recoveryCodesRemaining: enabled ? await repo.countUnusedRecoveryCodes(userId) : 0,
  };
}

// ---------- The second factor itself ----------

type Factor = 'totp' | 'recovery';

/**
 * Checks a code against a confirmed (or, while enrolling, pending) secret and spends it. A TOTP
 * code must come from a step newer than the last accepted one; a recovery code is spent with a
 * conditional update. Wrong codes count against the person, across every challenge and every
 * screen, and the fifth locks them out for a while.
 */
async function checkCode(userId: string, secret: Secret, rawCode: string): Promise<Factor> {
  const now = new Date();
  if (secret.lockedUntil && secret.lockedUntil > now) throw locked();

  const code = rawCode.replace(/\s/g, '');
  const fail = async (message: string): Promise<never> => {
    const lockedNow = await repo.registerFailure(
      userId,
      TWO_FACTOR_MAX_ATTEMPTS,
      new Date(now.getTime() + TWO_FACTOR_LOCK_MINUTES * 60_000),
    );
    if (lockedNow) throw locked();
    throw fieldError(401, 'INVALID_CODE', 'code', message);
  };

  if (/^\d{6}$/.test(code)) {
    const check = verifyTotp({
      secret: decryptSecret(secret.secretEncrypted, userId),
      code,
      nowMs: clock.now(),
      lastUsedStep: secret.lastUsedStep,
    });
    if (check.valid && (await repo.acceptStep(userId, check.step)) === 1) return 'totp';
    const replayed = !check.valid && check.reason === 'replayed';
    return fail(
      replayed || check.valid
        ? 'That code was already used. Wait for the next one and try again.'
        : 'That code is not right. Check your app and try again.',
    );
  }

  const normalized = normalizeRecoveryCode(code);
  if (secret.confirmedAt && looksLikeRecoveryCode(normalized)) {
    const stored = await repo.findRecoveryCode(userId, hashRecoveryCode(normalized));
    if (stored && !stored.usedAt && (await repo.spendRecoveryCode(stored.id, now)) === 1) {
      await repo.clearFailures(userId);
      return 'recovery';
    }
  }
  return fail('That code is not right. Check it and try again.');
}

async function requirePassword(user: User, password: string) {
  if (!(await verifyPassword(user.passwordHash, password))) throw wrongPassword();
}

async function requireConfirmed(userId: string): Promise<Secret> {
  const secret = await repo.findSecret(userId);
  if (!secret?.confirmedAt) {
    throw new AppError(409, 'TWO_FACTOR_NOT_ENABLED', 'Two-factor authentication is not turned on');
  }
  return secret;
}

// ---------- Enrolment ----------

/**
 * Starts enrolment: a fresh secret, encrypted, not yet active. Needs the current password so a
 * stolen session alone cannot attach someone else's authenticator to the account.
 */
export async function startEnrollment(
  user: User,
  input: TwoFactorEnrollInput,
): Promise<TwoFactorEnrollmentDto> {
  await requirePassword(user, input.password);
  if (await isEnabled(user.id)) {
    throw new AppError(409, 'TWO_FACTOR_ALREADY_ENABLED', 'Two-factor authentication is already on');
  }
  const secret = generateTotpSecret();
  try {
    await repo.createPendingSecret(user.id, encryptSecret(secret, user.id));
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new AppError(409, 'TWO_FACTOR_ALREADY_ENABLED', 'Two-factor authentication is already on');
    }
    throw err;
  }
  return {
    secret,
    otpauthUri: otpauthUri({ secret, issuer: ISSUER, accountName: user.email }),
    issuer: ISSUER,
    accountName: user.email,
  };
}

/** Turns two-factor on with a first valid code and returns the recovery codes, once. */
export async function confirmEnrollment(
  user: User,
  currentSessionId: string,
  input: TwoFactorConfirmInput,
): Promise<RecoveryCodesDto> {
  const secret = await repo.findSecret(user.id);
  if (!secret || secret.confirmedAt) {
    throw new AppError(409, 'NO_PENDING_ENROLLMENT', 'Start setting up two-factor authentication first');
  }
  const now = new Date();
  if (secret.lockedUntil && secret.lockedUntil > now) throw locked();

  const code = input.code.replace(/\s/g, '');
  const check = verifyTotp({
    secret: decryptSecret(secret.secretEncrypted, user.id),
    code,
    nowMs: clock.now(),
    lastUsedStep: null,
  });
  if (!check.valid) {
    const lockedNow = await repo.registerFailure(
      user.id,
      TWO_FACTOR_MAX_ATTEMPTS,
      new Date(now.getTime() + TWO_FACTOR_LOCK_MINUTES * 60_000),
    );
    if (lockedNow) throw locked();
    throw fieldError(400, 'INVALID_CODE', 'code', 'That code is not right. Check your app and try again.');
  }

  const codes = generateRecoveryCodes();
  await prisma.$transaction(async (tx) => {
    if ((await repo.confirmSecret(user.id, check.step, now, tx)) !== 1) {
      throw new AppError(409, 'NO_PENDING_ENROLLMENT', 'Two-factor authentication is already on');
    }
    await repo.replaceRecoveryCodes(
      user.id,
      codes.map((c) => hashRecoveryCode(normalizeRecoveryCode(c))),
      tx,
    );
    await authRepo.revokeUserSessions(user.id, now, currentSessionId, tx);
    await recordSecurityEvent(tx, user.id, 'security.two_factor_enabled');
  });
  return { recoveryCodes: codes };
}

// ---------- Disable and regenerate ----------

export async function disable(
  user: User,
  currentSessionId: string,
  input: TwoFactorDisableInput,
): Promise<void> {
  const secret = await requireConfirmed(user.id);
  await requirePassword(user, input.password);
  await checkCode(user.id, secret, input.code);

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await repo.deleteSecret(user.id, tx);
    await repo.deleteRecoveryCodes(user.id, tx);
    await repo.deleteChallengesFor(user.id, tx);
    await authRepo.revokeUserSessions(user.id, now, currentSessionId, tx);
    await recordSecurityEvent(tx, user.id, 'security.two_factor_disabled');
  });
}

export async function regenerateRecoveryCodes(
  user: User,
  input: RegenerateRecoveryCodesInput,
): Promise<RecoveryCodesDto> {
  const secret = await requireConfirmed(user.id);
  await requirePassword(user, input.password);
  await checkCode(user.id, secret, input.code);

  const codes = generateRecoveryCodes();
  await prisma.$transaction(async (tx) => {
    await repo.replaceRecoveryCodes(
      user.id,
      codes.map((c) => hashRecoveryCode(normalizeRecoveryCode(c))),
      tx,
    );
    await recordSecurityEvent(tx, user.id, 'security.recovery_codes_regenerated');
  });
  return { recoveryCodes: codes };
}

// ---------- Sign-in ----------

/** What login hands back instead of a session when the password was right but 2FA is on. */
export async function createChallenge(userId: string): Promise<TwoFactorChallengeDto> {
  const token = generateToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + TWO_FACTOR_CHALLENGE_TTL_SECONDS * 1000);
  await repo.deleteDeadChallenges(userId, now);
  await repo.createChallenge({ userId, tokenHash: hashToken(token), expiresAt });
  return { twoFactorRequired: true, challengeToken: token, expiresAt: expiresAt.toISOString() };
}

/** Finishes a login: only a valid code or recovery code creates the session. */
export async function completeLogin(
  input: TwoFactorLoginInput,
  req: Request,
  res: Response,
): Promise<User> {
  const now = new Date();
  const challenge = await repo.findChallengeByHash(hashToken(input.challengeToken));
  if (
    !challenge ||
    challenge.usedAt ||
    challenge.expiresAt <= now ||
    challenge.attempts >= TWO_FACTOR_MAX_ATTEMPTS
  ) {
    throw invalidChallenge();
  }
  const secret = await repo.findSecret(challenge.userId);
  if (!secret?.confirmedAt) throw invalidChallenge();
  if (secret.lockedUntil && secret.lockedUntil > now) throw locked();

  if ((await repo.consumeAttempt(challenge.id, now, TWO_FACTOR_MAX_ATTEMPTS)) !== 1) {
    throw invalidChallenge();
  }
  const factor = await checkCode(challenge.userId, secret, input.code);

  if ((await repo.markChallengeUsed(challenge.id, now)) !== 1) throw invalidChallenge();

  const user = await authRepo.updateUser(challenge.userId, { lastLoginAt: now });
  await startSession(user.id, req, res);
  await cancelResetOnSignIn(user.id); // Phase 13B: a waiting admin reset is cancelled by signing in
  if (factor === 'recovery') {
    const remaining = await repo.countUnusedRecoveryCodes(user.id);
    await prisma.$transaction((tx) =>
      recordSecurityEvent(tx, user.id, 'security.recovery_code_used', { remaining }),
    );
  }
  return user;
}
