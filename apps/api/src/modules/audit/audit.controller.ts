import type { Request, Response } from 'express';
import type { AuditExportQuery, AuditListQuery, AuditRetentionInput } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as exporter from './audit.export';
import * as retention from './audit.retention';
import * as service from './audit.service';

export async function list(req: Request, res: Response) {
  const { organization } = orgContext(req);
  ok(
    res,
    await service.list(organization.id, parsedQuery<AuditListQuery>(req), organization.timezone),
  );
}

export async function exportCsv(req: Request, res: Response) {
  await exporter.streamCsv(orgContext(req), parsedQuery<AuditExportQuery>(req), res);
}

export async function getRetention(req: Request, res: Response) {
  ok(res, { retention: await retention.get(orgContext(req)) });
}

export async function setRetention(req: Request, res: Response) {
  ok(res, { retention: await retention.set(orgContext(req), req.body as AuditRetentionInput) });
}
