import type { Request, Response } from 'express';
import type {
  CreateCustomFieldInput,
  CustomFieldListQuery,
  UpdateCustomFieldInput,
} from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './custom-fields.service';

const fid = (req: Request) => String(req.params.fieldId);

export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req), parsedQuery<CustomFieldListQuery>(req)));
}
export async function listForProject(req: Request, res: Response) {
  ok(res, await service.listForProject(orgContext(req), String(req.params.projectId)));
}
export async function create(req: Request, res: Response) {
  const field = await service.create(orgContext(req), req.body as CreateCustomFieldInput);
  ok(res, { field }, 201);
}
export async function update(req: Request, res: Response) {
  ok(res, {
    field: await service.update(orgContext(req), fid(req), req.body as UpdateCustomFieldInput),
  });
}
export async function remove(req: Request, res: Response) {
  await service.remove(orgContext(req), fid(req));
  ok(res, { deleted: true });
}
export async function purge(req: Request, res: Response) {
  await service.purge(orgContext(req), fid(req));
  ok(res, { purged: true });
}
