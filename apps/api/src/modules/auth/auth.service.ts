import type { Request, Response } from 'express';
import type {
  ChangePasswordInput,
  ForgotPasswordInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
  TwoFactorChallengeDto,
  UserDto,
} from '@work/shared';
import type { User } from '@prisma/client';
import { AppError } from '../../lib/errors';
import { generateToken, hashToken } from '../../lib/crypto';
import { logger } from '../../lib/logger';
import { getDummyHash, hashPassword, verifyPassword } from '../../lib/password';
import { prisma } from '../../lib/prisma';
import { enqueueEmail, type EmailJob } from '../../jobs/queues';
import * as repo from './auth.repository';
import { accountExistsEmail, passwordResetEmail, verificationEmail } from './auth.emails';
import { clearSessionCookie, startSession } from './session.service';
import * as twoFactor from '../two-factor/two-factor.service';
import * as twoFactorRepo from '../two-factor/two-factor.repository';

const HOUR_MS = 60 * 60 * 1000;
const VERIFY_TTL_MS = 24 * HOUR_MS;
const RESET_TTL_MS = HOUR_MS;

const invalidLink = () => new AppError(400, 'INVALID_TOKEN', 'This link is invalid or has expired');

export function toUserDto(user: User): UserDto {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
  };
}

/** A queue outage must not fail the request: the person can always use "resend". */
async function sendEmail(job: EmailJob) {
  try {
    await enqueueEmail(job);
  } catch (err) {
    logger.error({ err, subject: job.subject }, 'Could not queue email');
  }
}

async function issueEmailVerification(
  userId: string,
  db: Parameters<typeof repo.createEmailVerification>[1],
) {
  const token = generateToken();
  await repo.deleteUnusedEmailVerifications(userId, db);
  await repo.createEmailVerification(
    { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + VERIFY_TTL_MS) },
    db,
  );
  return token;
}

async function issuePasswordReset(
  userId: string,
  db: Parameters<typeof repo.createPasswordReset>[1],
) {
  const token = generateToken();
  await repo.deleteUnusedPasswordResets(userId, db);
  await repo.createPasswordReset(
    { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) },
    db,
  );
  return token;
}

/**
 * Always resolves the same way whether or not the email is already registered,
 * so the endpoint cannot be used to discover who has an account.
 */
export async function register(input: RegisterInput): Promise<void> {
  const passwordHash = await hashPassword(input.password); // always hash, to keep timing similar

  const existing = await repo.findUserByEmail(input.email);
  if (existing) {
    if (existing.emailVerifiedAt) {
      await sendEmail(accountExistsEmail(existing.email, existing.name));
    } else {
      const token = await issueEmailVerification(existing.id, prisma);
      await sendEmail(verificationEmail(existing.email, existing.name, token));
    }
    return;
  }

  try {
    const { user, token } = await prisma.$transaction(async (tx) => {
      const user = await repo.createUser(
        { email: input.email, name: input.name, passwordHash },
        tx,
      );
      const token = await issueEmailVerification(user.id, tx);
      return { user, token };
    });
    await sendEmail(verificationEmail(user.email, user.name, token));
  } catch (err) {
    // Two registrations for the same address raced; the other one wins.
    if ((err as { code?: string })?.code === 'P2002') return;
    throw err;
  }
}

export async function verifyEmail(token: string): Promise<void> {
  const record = await repo.findEmailVerificationByHash(hashToken(token));
  const now = new Date();
  if (!record || record.usedAt || record.expiresAt <= now) throw invalidLink();

  await prisma.$transaction(async (tx) => {
    if ((await repo.consumeEmailVerification(record.id, now, tx)) !== 1) throw invalidLink();
    await repo.updateUser(
      record.userId,
      { emailVerifiedAt: record.user.emailVerifiedAt ?? now },
      tx,
    );
  });
}

export async function resendVerification(email: string): Promise<void> {
  const user = await repo.findUserByEmail(email);
  if (!user || user.emailVerifiedAt) return;
  const token = await issueEmailVerification(user.id, prisma);
  await sendEmail(verificationEmail(user.email, user.name, token));
}

/**
 * A correct password signs in only when the account has no second factor. With two-factor on it
 * creates no session: it returns a short-lived challenge, and only a valid code (see
 * two-factor.service completeLogin) turns that into a session.
 */
export async function login(
  input: LoginInput,
  req: Request,
  res: Response,
): Promise<{ user: UserDto } | TwoFactorChallengeDto> {
  const user = await repo.findUserByEmail(input.email);
  const passwordOk = await verifyPassword(
    user?.passwordHash ?? (await getDummyHash()),
    input.password,
  );
  if (!user || !passwordOk) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
  }
  if (!user.emailVerifiedAt) {
    throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Confirm your email address before signing in');
  }

  if (await twoFactor.isEnabled(user.id)) return twoFactor.createChallenge(user.id);

  const updated = await repo.updateUser(user.id, { lastLoginAt: new Date() });
  await startSession(user.id, req, res);
  return { user: toUserDto(updated) };
}

export async function logout(sessionId: string | undefined, res: Response): Promise<void> {
  if (sessionId) await repo.revokeSession(sessionId, new Date());
  clearSessionCookie(res);
}

export async function forgotPassword(input: ForgotPasswordInput): Promise<void> {
  const user = await repo.findUserByEmail(input.email);
  if (!user) return;
  const token = await issuePasswordReset(user.id, prisma);
  await sendEmail(passwordResetEmail(user.email, user.name, token));
}

export async function resetPassword(input: ResetPasswordInput): Promise<void> {
  const record = await repo.findPasswordResetByHash(hashToken(input.token));
  const now = new Date();
  if (!record || record.usedAt || record.expiresAt <= now) throw invalidLink();

  const passwordHash = await hashPassword(input.password);
  await prisma.$transaction(async (tx) => {
    if ((await repo.consumePasswordReset(record.id, now, tx)) !== 1) throw invalidLink();
    // Receiving the email proves the person controls the address.
    await repo.updateUser(
      record.userId,
      { passwordHash, emailVerifiedAt: record.user.emailVerifiedAt ?? now },
      tx,
    );
    await repo.invalidateOtherPasswordResets(record.userId, now, tx);
    await repo.revokeUserSessions(record.userId, now, undefined, tx);
    // A reset never skips the second factor: it signs nobody in, and any half-finished sign-in
    // from before it is dropped, so the person still needs their code afterwards.
    await twoFactorRepo.deleteChallengesFor(record.userId, tx);
  });
}

export async function changePassword(
  user: User,
  currentSessionId: string,
  input: ChangePasswordInput,
): Promise<void> {
  if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
    throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Your current password is incorrect', {
      currentPassword: ['Your current password is incorrect'],
    });
  }
  const passwordHash = await hashPassword(input.newPassword);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await repo.updateUser(user.id, { passwordHash }, tx);
    await repo.revokeUserSessions(user.id, now, currentSessionId, tx);
  });
}

export async function updateProfile(userId: string, name: string): Promise<UserDto> {
  return toUserDto(await repo.updateUser(userId, { name }));
}
