import { Router, type Request } from 'express';
import { AppError } from '../../lib/errors';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { validateBody } from '../../middleware/validate';
import { requireIntegrationsManage } from '../integrations/integrations.permissions';
import { apiSettingsSchema, createApiKeySchema } from './api-keys.schemas';
import * as service from './api-keys.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const keyId = (req: Request) => {
  const id = String(req.params.keyId);
  if (!UUID.test(id)) throw new AppError(404, 'API_KEY_NOT_FOUND', 'API key not found');
  return id;
};

/** Mounted at /organizations/:orgId/api-keys. Signed-in session only: a key cannot make keys. */
export function createApiKeysRouter() {
  const r = Router({ mergeParams: true });
  r.get('/settings', async (req, res) => ok(res, await service.getSettings(orgContext(req).organization.id)));
  r.put('/settings', requireIntegrationsManage, validateBody(apiSettingsSchema), async (req, res) =>
    ok(res, await service.saveSettings(orgContext(req), req.body)),
  );
  r.get('/', async (req, res) => ok(res, await service.list(orgContext(req))));
  r.post('/', validateBody(createApiKeySchema), async (req, res) =>
    ok(res, await service.create(orgContext(req), req.body), 201),
  );
  r.delete('/:keyId', async (req, res) => {
    await service.revoke(orgContext(req), keyId(req));
    ok(res, { revoked: true });
  });
  return r;
}
