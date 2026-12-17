import express, { Router } from 'express';
import { ATTACHMENT_MAX_BYTES, attachmentUploadQuerySchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateQuery } from '../../middleware/validate';
import * as c from './attachments.controller';

/**
 * Mounted at /organizations/:orgId/issues/:issueRef/attachments.
 *
 * An upload is the raw file as the request body, with the name in `?filename=` and the type in
 * Content-Type. The permission check runs before the body is read, so a caller who may not upload
 * never makes the server buffer a file. The parser's own limit answers 413 for a file that is too big.
 */
export function createAttachmentsRouter() {
  const r = Router({ mergeParams: true });
  const view = requirePermission('members.view');

  r.get('/', view, c.list);
  r.post(
    '/',
    requirePermission('attachments.upload'),
    validateQuery(attachmentUploadQuerySchema),
    express.raw({ type: () => true, limit: ATTACHMENT_MAX_BYTES }),
    c.upload,
  );
  r.get('/:attachmentId/link', view, c.link);
  r.get('/:attachmentId/content', view, c.content);
  r.delete('/:attachmentId', requirePermission('attachments.upload'), c.remove);
  return r;
}
