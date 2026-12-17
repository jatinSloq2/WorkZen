import type { Request, Response } from 'express';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import * as service from './workflows.service';

export async function forProject(req: Request, res: Response) {
  ok(res, { workflow: await service.forProject(orgContext(req), String(req.params.projectId)) });
}
