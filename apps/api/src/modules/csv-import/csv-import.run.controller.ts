import type { Request, Response } from 'express';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import * as confirm from './csv-import.confirm';

const project = (req: Request) => String(req.params.projectId);
const job = (req: Request) => String(req.params.jobId);

export async function confirmImport(req: Request, res: Response) {
  ok(res, { import: await confirm.confirm(orgContext(req), project(req), job(req)) }, 202);
}
export async function progress(req: Request, res: Response) {
  ok(res, { import: await confirm.progress(orgContext(req), project(req), job(req)) });
}
export async function cancel(req: Request, res: Response) {
  ok(res, { import: await confirm.cancel(orgContext(req), project(req), job(req)) });
}
export async function report(req: Request, res: Response) {
  ok(res, await confirm.reportLink(orgContext(req), project(req), job(req)));
}
