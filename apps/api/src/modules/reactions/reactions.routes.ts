import { Router } from 'express';
import { requirePermission } from '../../middleware/organization';
import * as c from './reactions.controller';

/**
 * Mounted at /organizations/:orgId/issues/:issueRef. Reactions on the issue itself and on one of
 * its comments. `:emoji` is URL-encoded and must be one of the fixed set. Adding twice is fine.
 */
export function createReactionsRouter() {
  const r = Router({ mergeParams: true });
  const write = requirePermission('reactions.create');
  const read = requirePermission('members.view');

  r.get('/reactions', read, c.listForIssue);
  r.put('/reactions/:emoji', write, c.add);
  r.delete('/reactions/:emoji', write, c.remove);
  r.put('/comments/:commentId/reactions/:emoji', write, c.add);
  r.delete('/comments/:commentId/reactions/:emoji', write, c.remove);
  return r;
}
