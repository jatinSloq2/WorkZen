import type { Request, Response } from 'express';
import type { CreateLabelInput, UpdateLabelInput } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import * as service from './labels.service';

export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req)));
}
export async function create(req: Request, res: Response) {
  ok(res, { label: await service.create(orgContext(req), req.body as CreateLabelInput) }, 201);
}
export async function update(req: Request, res: Response) {
  const label = await service.update(
    orgContext(req),
    String(req.params.labelId),
    req.body as UpdateLabelInput,
  );
  ok(res, { label });
}
export async function remove(req: Request, res: Response) {
  await service.remove(orgContext(req), String(req.params.labelId));
  ok(res, { deleted: true });
}
