import { Router, type Request } from 'express';
import { z } from 'zod';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { validateBody } from '../../middleware/validate';
import { requireIntegrationsManage } from '../integrations/integrations.permissions';
import * as service from './github.service';

const param = (req: Request, name: string) => String(req.params[name]);
const connectBody = z
  .object({
    code: z.string().min(1).max(200),
    installationId: z.number().int().positive(),
    state: z.string().min(1).max(500),
  })
  .strict();
const linkBody = z.object({ repositoryId: z.string().uuid() }).strict();
const branchBody = z
  .object({ repositoryId: z.string().uuid(), name: z.string().min(1).max(200) })
  .strict();

/** Mounted at /organizations/:orgId/github. */
export function createGithubRouter() {
  const r = Router({ mergeParams: true });
  const manage = requireIntegrationsManage;

  r.get('/', manage, async (req, res) => ok(res, await service.status(orgContext(req))));
  r.get('/install-url', manage, async (req, res) => ok(res, await service.installUrl(orgContext(req))));
  r.post('/installation', manage, validateBody(connectBody), async (req, res) =>
    ok(res, await service.connect(orgContext(req), req.body)),
  );
  r.post('/sync', manage, async (req, res) => ok(res, await service.sync(orgContext(req))));

  r.get('/projects/:projectId', async (req, res) =>
    ok(res, await service.projectRepositories(orgContext(req), param(req, 'projectId'))),
  );
  r.post('/projects/:projectId', validateBody(linkBody), async (req, res) =>
    ok(
      res,
      await service.linkRepository(orgContext(req), param(req, 'projectId'), req.body.repositoryId),
    ),
  );
  r.delete('/projects/:projectId/:repositoryId', async (req, res) =>
    ok(
      res,
      await service.unlinkRepository(
        orgContext(req),
        param(req, 'projectId'),
        param(req, 'repositoryId'),
      ),
    ),
  );

  r.get('/projects/:projectId/pulls', async (req, res) =>
    ok(res, await service.projectPulls(orgContext(req), param(req, 'projectId'))),
  );

  r.get('/issues/:ref', async (req, res) =>
    ok(res, await service.development(orgContext(req), param(req, 'ref'))),
  );
  r.get('/issues/:ref/repositories/:repositoryId/branches', async (req, res) =>
    ok(
      res,
      await service.branchNames(orgContext(req), param(req, 'ref'), param(req, 'repositoryId')),
    ),
  );
  r.post('/issues/:ref/branches', validateBody(branchBody), async (req, res) =>
    ok(res, await service.addBranch(orgContext(req), param(req, 'ref'), req.body)),
  );
  r.delete('/issues/:ref/branches/:branchId', async (req, res) =>
    ok(
      res,
      await service.removeBranch(orgContext(req), param(req, 'ref'), param(req, 'branchId')),
    ),
  );
  return r;
}
