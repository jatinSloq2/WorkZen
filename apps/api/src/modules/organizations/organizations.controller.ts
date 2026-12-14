import type { Request, Response } from 'express';
import type { CreateOrganizationInput, UpdateOrganizationInput } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import * as service from './organizations.service';

export async function list(req: Request, res: Response) {
  ok(res, { organizations: await service.listMine(req.auth!.user.id) });
}

export async function create(req: Request, res: Response) {
  const organization = await service.create(req.auth!.user, req.body as CreateOrganizationInput);
  ok(res, { organization }, 201);
}

export async function get(req: Request, res: Response) {
  const { organization, membership } = orgContext(req);
  ok(res, {
    organization: service.toSummaryDto(organization, membership),
  });
}

export async function update(req: Request, res: Response) {
  const organization = await service.update(orgContext(req), req.body as UpdateOrganizationInput);
  ok(res, { organization });
}

export async function overview(req: Request, res: Response) {
  ok(res, { overview: await service.overview(orgContext(req)) });
}
