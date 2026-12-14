import type { Request, Response } from 'express';
import type {
  ChangePasswordInput,
  ForgotPasswordInput,
  LoginInput,
  RegisterInput,
  ResendVerificationInput,
  ResetPasswordInput,
  UpdateProfileInput,
  VerifyEmailInput,
} from '@work/shared';
import { ok } from '../../lib/http';
import * as service from './auth.service';
import { resolveSession } from './session.service';

export async function register(req: Request, res: Response) {
  await service.register(req.body as RegisterInput);
  ok(res, { message: 'Check your email to confirm your address' }, 201);
}

export async function verifyEmail(req: Request, res: Response) {
  await service.verifyEmail((req.body as VerifyEmailInput).token);
  ok(res, { message: 'Email confirmed' });
}

export async function resendVerification(req: Request, res: Response) {
  await service.resendVerification((req.body as ResendVerificationInput).email);
  ok(res, { message: 'If that address needs confirming, we sent a new link' });
}

export async function login(req: Request, res: Response) {
  ok(res, { user: await service.login(req.body as LoginInput, req, res) });
}

export async function logout(req: Request, res: Response) {
  const current = await resolveSession(req);
  await service.logout(current?.session.id, res);
  ok(res, { message: 'Signed out' });
}

export async function me(req: Request, res: Response) {
  ok(res, { user: service.toUserDto(req.auth!.user) });
}

export async function updateMe(req: Request, res: Response) {
  ok(res, {
    user: await service.updateProfile(req.auth!.user.id, (req.body as UpdateProfileInput).name),
  });
}

export async function forgotPassword(req: Request, res: Response) {
  await service.forgotPassword(req.body as ForgotPasswordInput);
  ok(res, { message: 'If an account exists for that address, we sent a reset link' });
}

export async function resetPassword(req: Request, res: Response) {
  await service.resetPassword(req.body as ResetPasswordInput);
  ok(res, { message: 'Password updated. Sign in with your new password' });
}

export async function changePassword(req: Request, res: Response) {
  await service.changePassword(
    req.auth!.user,
    req.auth!.session.id,
    req.body as ChangePasswordInput,
  );
  ok(res, { message: 'Password updated. Other devices were signed out' });
}
