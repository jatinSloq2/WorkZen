import { Router, type Request } from 'express';
import { AppError } from '../../lib/errors';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { validateBody } from '../../middleware/validate';
import { requireIntegrationsManage } from '../integrations/integrations.permissions';
import { createWebhookSchema, updateWebhookSchema, webhookSettingsSchema } from './webhooks.schemas';
import * as service from './webhooks.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (req: Request) => {
  const value = String(req.params.webhookId);
  if (!UUID.test(value)) throw new AppError(404, 'WEBHOOK_NOT_FOUND', 'Webhook not found');
  return value;
};

/** Mounted at /organizations/:orgId/webhooks. Owners and admins only. */
export function createWebhooksRouter() {
  const r = Router({ mergeParams: true });
  r.use(requireIntegrationsManage);

  r.get('/settings', async (req, res) => ok(res, await service.getSettings(orgContext(req))));
  r.put('/settings', validateBody(webhookSettingsSchema), async (req, res) =>
    ok(res, await service.saveSettings(orgContext(req), req.body.enabled)),
  );
  r.get('/', async (req, res) => ok(res, await service.list(orgContext(req))));
  r.post('/', validateBody(createWebhookSchema), async (req, res) =>
    ok(res, await service.create(orgContext(req), req.body), 201),
  );
  r.patch('/:webhookId', validateBody(updateWebhookSchema), async (req, res) =>
    ok(res, await service.update(orgContext(req), id(req), req.body)),
  );
  r.delete('/:webhookId', async (req, res) => {
    await service.remove(orgContext(req), id(req));
    ok(res, { deleted: true });
  });
  r.post('/:webhookId/pause', async (req, res) => ok(res, await service.setPaused(orgContext(req), id(req), true)));
  r.post('/:webhookId/resume', async (req, res) => ok(res, await service.setPaused(orgContext(req), id(req), false)));
  r.get('/:webhookId/deliveries', async (req, res) => ok(res, await service.deliveries(orgContext(req), id(req))));
  r.post('/:webhookId/test', async (req, res) => ok(res, await service.sendTest(orgContext(req), id(req)), 201));
  return r;
}
