import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { issueFilteredListQuerySchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateQuery } from '../../middleware/validate';
import * as c from './issue-filter.controller';

/**
 * The issue list with a `filter` parameter. Mount it on the organization router BEFORE the issues
 * router:
 *
 *   org.get('/issues', ...issueFilteredListRoute);
 *
 * It answers only when `?filter=` is present and otherwise passes the request on to the existing
 * list, which stays exactly as it was. Spread as handlers so one line mounts it.
 */
const onlyWithFilter = (req: Request, _res: Response, next: NextFunction) =>
  req.query.filter === undefined ? next('route') : next();

export const issueFilteredListRoute: RequestHandler[] = [
  requirePermission('members.view'),
  onlyWithFilter,
  validateQuery(issueFilteredListQuerySchema),
  c.list,
];
