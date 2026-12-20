import type { Request, Response } from 'express';
import type { ImportProblemsQuery, ImportUploadQuery } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './csv-import.service';

const project = (req: Request) => String(req.params.projectId);
const job = (req: Request) => String(req.params.jobId);

export async function upload(req: Request, res: Response) {
  const q = parsedQuery<ImportUploadQuery>(req);
  const dto = await service.upload(orgContext(req), project(req), {
    filename: q.filename,
    delimiter: q.delimiter,
    body: req.body,
  });
  ok(res, { import: dto }, 201);
}

export async function get(req: Request, res: Response) {
  ok(res, { import: await service.get(orgContext(req), project(req), job(req)) });
}

export async function saveMapping(req: Request, res: Response) {
  ok(res, { import: await service.saveMapping(orgContext(req), project(req), job(req), req.body) });
}

export async function applyPreset(req: Request, res: Response) {
  const result = await service.applyPreset(orgContext(req), project(req), job(req), req.body);
  ok(res, { import: result.job, matched: result.matched, unmatched: result.unmatched });
}

export async function preview(req: Request, res: Response) {
  const result = await service.preview(orgContext(req), project(req), job(req));
  ok(res, { import: result.job, problems: result.problems });
}

export async function problems(req: Request, res: Response) {
  ok(
    res,
    await service.problems(orgContext(req), project(req), job(req), parsedQuery<ImportProblemsQuery>(req)),
  );
}

export async function remove(req: Request, res: Response) {
  ok(res, await service.remove(orgContext(req), project(req), job(req)));
}
