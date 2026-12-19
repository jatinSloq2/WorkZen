import type { Request, Response } from 'express';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import * as service from './workspace-export.service';

export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req)));
}

/** 202: the work happens in the background. */
export async function request(req: Request, res: Response) {
  ok(res, { export: await service.request(orgContext(req)) }, 202);
}

export async function get(req: Request, res: Response) {
  ok(res, { export: await service.get(orgContext(req), String(req.params.exportId)) });
}

export async function download(req: Request, res: Response) {
  ok(res, await service.downloadLink(orgContext(req), String(req.params.exportId)));
}
