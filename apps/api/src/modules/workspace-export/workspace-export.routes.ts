import { Router } from 'express';
import { requirePermission } from '../../middleware/organization';
import * as c from './workspace-export.controller';

/**
 * Mounted at /organizations/:orgId/data-exports. Owner only: `data.export` is granted to no one
 * else, so an admin gets 403 and a stranger to the workspace never gets this far (404).
 */
export function createWorkspaceExportRouter() {
  const r = Router({ mergeParams: true });
  const use = requirePermission('data.export');
  r.get('/', use, c.list);
  r.post('/', use, c.request);
  r.get('/:exportId', use, c.get);
  // A POST because it writes an audit entry and creates a new signed link each time.
  r.post('/:exportId/download', use, c.download);
  return r;
}
