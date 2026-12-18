import type { Request, Response } from 'express';
import { ok } from '../../lib/http';
import * as service from './sessions.service';

export async function list(req: Request, res: Response) {
  ok(res, { sessions: await service.list(req.auth!.user.id, req.auth!.session.id) });
}

export async function revoke(req: Request, res: Response) {
  await service.revokeOne(req.auth!.user.id, req.auth!.session.id, String(req.params.sessionId), res);
  ok(res, { message: 'Signed out' });
}

export async function revokeOthers(req: Request, res: Response) {
  const count = await service.revokeOthers(req.auth!.user.id, req.auth!.session.id);
  ok(res, { revoked: count, message: 'Signed out everywhere else' });
}
