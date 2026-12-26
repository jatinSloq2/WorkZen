import { Router } from 'express';
import { validateBody } from '../../middleware/validate';
import * as c from './integrations.controller';
import { requireIntegrationsManage } from './integrations.permissions';
import { settingBodySchema } from './integrations.schemas';

/** Mounted at /organizations/:orgId/integrations, after the tenant and suspension gate. */
export function createIntegrationsRouter() {
  const r = Router({ mergeParams: true });
  r.use(requireIntegrationsManage);

  r.get('/', c.overview);
  r.put('/settings/:kind', validateBody(settingBodySchema), c.setEnabled);
  r.post('/connections/:connectionId/disable', c.disable);
  r.delete('/connections/:connectionId', c.disconnect);
  return r;
}
