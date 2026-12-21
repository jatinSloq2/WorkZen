import { finished } from 'node:stream';
import express, { Router, type RequestHandler } from 'express';
import {
  IMPORT_CONTENT_TYPES,
  IMPORT_FILE_EXTENSIONS,
  IMPORT_MAX_BYTES,
  applyImportPresetSchema,
  importProblemsQuerySchema,
  importUploadQuerySchema,
  saveImportMappingSchema,
  type ImportUploadQuery,
} from '@work/shared';
import { AppError } from '../../lib/errors';
import { orgContext, requirePermission } from '../../middleware/organization';
import type { Limiters } from '../../middleware/rate-limit';
import { parsedQuery, validateBody, validateQuery } from '../../middleware/validate';
import * as c from './csv-import.controller';
import * as run from './csv-import.run.controller';
import * as service from './csv-import.service';

/** Checks who is asking and which project, before any of the file is read. */
const mayImport: RequestHandler = async (req, _res, next) => {
  await service.loadProject(orgContext(req), String(req.params.projectId));
  next();
};

/**
 * Refuses a wrong type or size from the headers alone, so a file that cannot be accepted is never
 * read. The declared type and the extension are only claims; the bytes are judged after the body
 * arrives. Content-Length is checked here, and the raw parser's own limit covers a body that sends
 * no length or lies about it.
 */
const precheckUpload: RequestHandler = (req, _res, next) => {
  const { filename } = parsedQuery<ImportUploadQuery>(req);
  const extension = service.extensionOf(filename);
  if (!(IMPORT_FILE_EXTENSIONS as readonly string[]).includes(extension)) {
    throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', 'Upload a .csv file (a .tsv or .txt file with tabs also works)');
  }
  const type = (req.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!(IMPORT_CONTENT_TYPES as readonly string[]).includes(type)) {
    throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', 'Send the file as text/csv');
  }
  const declared = req.get('content-length');
  if (declared !== undefined) {
    const bytes = Number(declared);
    if (!Number.isInteger(bytes) || bytes < 0) throw new AppError(400, 'BAD_REQUEST', 'Invalid Content-Length');
    if (bytes === 0) throw new AppError(422, 'EMPTY_FILE', 'The file is empty');
    if (bytes > IMPORT_MAX_BYTES) {
      const tooLarge = new AppError(413, 'FILE_TOO_LARGE', `Files can be up to ${IMPORT_MAX_BYTES / (1024 * 1024)} MB`);
      // Answering while the client is still sending can reset the connection (seen on Windows), and
      // the client never sees the 413. A slightly too large file is read and thrown away first.
      if (bytes > IMPORT_MAX_BYTES * 2) throw tooLarge;
      finished(req, () => next(tooLarge));
      req.resume();
      return;
    }
  }
  next();
};

/**
 * Mounted at /organizations/:orgId/projects/:projectId/imports, after the tenant gate (a stranger
 * gets 404). Every route needs `import.manage`; the service adds the project rules (a private
 * project the caller cannot open is 404, and a manager imports only into projects they run).
 */
export function createCsvImportRouter(limit: Limiters) {
  const r = Router({ mergeParams: true });
  const manage = requirePermission('import.manage');

  r.post(
    '/',
    manage,
    limit.importUpload,
    mayImport,
    validateQuery(importUploadQuerySchema),
    precheckUpload,
    express.raw({ type: () => true, limit: IMPORT_MAX_BYTES }),
    c.upload,
  );
  r.get('/:jobId', manage, c.get);
  r.put('/:jobId/mapping', manage, validateBody(saveImportMappingSchema), c.saveMapping);
  r.post('/:jobId/preset', manage, validateBody(applyImportPresetSchema), c.applyPreset);
  r.post('/:jobId/preview', manage, limit.importPreview, c.preview);
  r.get('/:jobId/problems', manage, validateQuery(importProblemsQuerySchema), c.problems);
  r.delete('/:jobId', manage, c.remove);
  // Phase 12B-2b: confirm, progress, cancel, report
  r.post('/:jobId/confirm', manage, limit.importConfirm, run.confirmImport);
  r.get('/:jobId/progress', manage, run.progress);
  r.post('/:jobId/cancel', manage, run.cancel);
  r.get('/:jobId/report', manage, run.report);
  return r;
}
