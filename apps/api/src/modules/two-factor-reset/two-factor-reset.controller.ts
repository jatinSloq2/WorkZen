import type { Request, Response } from 'express';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import * as service from './two-factor-reset.service';

export async function state(req: Request, res: Response) {
  ok(res, { reset: await service.state(orgContext(req), String(req.params.memberId)) });
}

export async function request(req: Request, res: Response) {
  ok(res, { reset: await service.request(orgContext(req), String(req.params.memberId)) }, 201);
}

export async function cancel(req: Request, res: Response) {
  await service.cancel(orgContext(req), String(req.params.memberId));
  ok(res, { message: 'The two-factor reset was cancelled' });
}

/** Public: the token from the email is the credential. */
export async function cancelWithToken(req: Request, res: Response) {
  await service.cancelWithToken(req.body.token);
  ok(res, { message: 'The two-factor reset was cancelled. Nothing about your account changed' });
}
