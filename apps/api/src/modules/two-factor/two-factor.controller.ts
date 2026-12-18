import type { Request, Response } from 'express';
import type {
  RegenerateRecoveryCodesInput,
  TwoFactorConfirmInput,
  TwoFactorDisableInput,
  TwoFactorEnrollInput,
  TwoFactorLoginInput,
} from '@work/shared';
import { ok } from '../../lib/http';
import { toUserDto } from '../auth/auth.service';
import * as service from './two-factor.service';

export async function status(req: Request, res: Response) {
  ok(res, { twoFactor: await service.status(req.auth!.user.id) });
}

export async function enroll(req: Request, res: Response) {
  ok(res, {
    enrollment: await service.startEnrollment(req.auth!.user, req.body as TwoFactorEnrollInput),
  });
}

export async function confirm(req: Request, res: Response) {
  ok(
    res,
    await service.confirmEnrollment(
      req.auth!.user,
      req.auth!.session.id,
      req.body as TwoFactorConfirmInput,
    ),
  );
}

export async function disable(req: Request, res: Response) {
  await service.disable(req.auth!.user, req.auth!.session.id, req.body as TwoFactorDisableInput);
  ok(res, { message: 'Two-factor authentication is off. Your other devices were signed out' });
}

export async function regenerate(req: Request, res: Response) {
  ok(
    res,
    await service.regenerateRecoveryCodes(req.auth!.user, req.body as RegenerateRecoveryCodesInput),
  );
}

export async function login(req: Request, res: Response) {
  const user = await service.completeLogin(req.body as TwoFactorLoginInput, req, res);
  ok(res, { user: toUserDto(user) });
}
