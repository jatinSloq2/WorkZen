import { Router, type Request } from 'express';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { validateBody } from '../../middleware/validate';
import { requireIntegrationsManage } from '../integrations/integrations.permissions';
import { connectSchema, linkSchema } from './slack.schemas';
import * as service from './slack.service';

const projectId = (req: Request) => String(req.params.projectId);

/** Mounted at /organizations/:orgId/slack. */
export function createSlackRouter() {
  const r = Router({ mergeParams: true });
  const manage = requireIntegrationsManage;
  r.get('/', manage, async (req, res) => ok(res, await service.status(orgContext(req))));
  r.get('/install-url', manage, async (req, res) =>
    ok(res, await service.installUrl(orgContext(req))),
  );
  r.post('/installation', manage, validateBody(connectSchema), async (req, res) =>
    ok(res, await service.connect(orgContext(req), req.body)),
  );
  r.get('/projects/:projectId', async (req, res) =>
    ok(res, await service.projectChannel(orgContext(req), projectId(req))),
  );
  r.put('/projects/:projectId', validateBody(linkSchema), async (req, res) =>
    ok(res, await service.setProjectChannel(orgContext(req), projectId(req), req.body)),
  );
  r.delete('/projects/:projectId', async (req, res) =>
    ok(res, await service.removeProjectChannel(orgContext(req), projectId(req))),
  );
  return r;
}
