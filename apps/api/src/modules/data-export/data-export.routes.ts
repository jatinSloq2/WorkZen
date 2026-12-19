import { Router } from 'express';
import type { Limiters } from '../../middleware/rate-limit';
import { requireAuth } from '../../middleware/require-auth';
import * as c from './data-export.controller';

/** Mounted on /auth/me/data-export. A POST because it does work and is rate limited. */
export function createDataExportRouter(limit: Limiters) {
  const r = Router();
  r.post('/', requireAuth, limit.dataExport, c.create);
  return r;
}
