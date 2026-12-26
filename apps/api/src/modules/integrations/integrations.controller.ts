import type { Request, Response } from 'express';
import { AppError } from '../../lib/errors';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { kindSchema } from './integrations.schemas';
import * as service from './integrations.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function connectionId(req: Request): string {
  const id = String(req.params.connectionId);
  if (!UUID.test(id)) throw new AppError(404, 'CONNECTION_NOT_FOUND', 'Connection not found');
  return id;
}

export async function overview(req: Request, res: Response) {
  ok(res, await service.overview(orgContext(req)));
}
export async function setEnabled(req: Request, res: Response) {
  const kind = kindSchema.safeParse(req.params.kind);
  if (!kind.success) throw new AppError(404, 'INTEGRATION_NOT_FOUND', 'Integration not found');
  ok(res, await service.setEnabled(orgContext(req), kind.data, (req.body as { enabled: boolean }).enabled));
}
export async function disable(req: Request, res: Response) {
  ok(res, await service.disable(orgContext(req), connectionId(req)));
}
export async function disconnect(req: Request, res: Response) {
  await service.disconnect(orgContext(req), connectionId(req));
  ok(res, { deleted: true });
}
