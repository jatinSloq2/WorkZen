import type { Request, Response } from 'express';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import * as service from './offboarding.service';

export async function preview(req: Request, res: Response) {
  ok(res, { preview: await service.preview(orgContext(req), String(req.params.memberId)) });
}

export async function offboard(req: Request, res: Response) {
  ok(res, { result: await service.offboard(orgContext(req), String(req.params.memberId), req.body) });
}
