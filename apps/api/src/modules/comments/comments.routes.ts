import { Router } from 'express';
import {
  commentListQuerySchema,
  createCommentSchema,
  mentionableQuerySchema,
  updateCommentSchema,
} from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as c from './comments.controller';

/**
 * Mounted at /organizations/:orgId/issues/:issueRef/comments, after the tenant gate. The route
 * permission is the coarse check. The service then hides issues in projects the caller cannot
 * see (404) and applies the narrower rules: only the author edits, only the author, an owner,
 * an admin or the project's own manager deletes.
 *
 * `:issueRef` is an issue id or a key such as WZ-12.
 */
export function createCommentsRouter() {
  const r = Router({ mergeParams: true });
  const write = requirePermission('comments.create');

  r.get('/', requirePermission('members.view'), validateQuery(commentListQuerySchema), c.list);
  // Before the :commentId routes, so "mentionable" is never read as a comment id.
  r.get('/mentionable', write, validateQuery(mentionableQuerySchema), c.mentionable);
  r.post('/', validateBody(createCommentSchema), write, c.create);
  r.get('/:commentId/history', requirePermission('members.view'), c.history);
  r.patch('/:commentId', validateBody(updateCommentSchema), write, c.update);
  r.delete('/:commentId', write, c.remove);
  return r;
}
