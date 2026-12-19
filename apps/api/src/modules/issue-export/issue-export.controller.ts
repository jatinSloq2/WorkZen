import type { Request, Response } from 'express';
import type { IssueExportQuery } from '@work/shared';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as exporter from './issue-export.service';

export async function exportCsv(req: Request, res: Response) {
  await exporter.streamCsv(orgContext(req), parsedQuery<IssueExportQuery>(req), res);
}
