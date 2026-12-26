import { ok } from '../../lib/http';
import * as billing from '../billing/billing.service';
import { Router } from 'express';
import { assignPlanSchema, planSchema, platformAuditQuerySchema, platformOrgListQuerySchema, platformReasonBodySchema, type PlanInput } from '@work/shared';
import type { Limiters } from '../../middleware/rate-limit';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as c from './platform-admin.controller';
import { requirePlatformPermission, requirePlatformStaff } from './platform-admin.gate';
import * as mail from './platform-mail';

/**
 * Everything under /api/v1/platform-admin. Its own gate runs first on EVERY path below, known or
 * not, so anyone who is not staff gets the same 404 whatever they ask for. It shares nothing with
 * the organization routes. Reads need `platform.view`; suspending needs `platform.suspend`.
 */
export function createPlatformAdminRouter(limit: Limiters) {
  const r = Router();
  r.use(requirePlatformStaff, limit.platformAdmin);

  r.get('/me', c.me);

  r.use(requirePlatformPermission('platform.view'));
  r.get('/organizations', validateQuery(platformOrgListQuerySchema), c.listOrganizations);
  r.get('/organizations/:id', c.organization);
  r.get('/health', c.health);
  r.get('/usage', c.usage);
  r.get('/audit', validateQuery(platformAuditQuerySchema), c.auditTrail);

  r.post(
    '/organizations/:id/suspend',
    requirePlatformPermission('platform.suspend'),
    validateBody(platformReasonBodySchema),
    c.suspend,
  );
  r.post(
    '/organizations/:id/reactivate',
    requirePlatformPermission('platform.suspend'),
    validateBody(platformReasonBodySchema),
    c.reactivate,
  );

  const canBill = requirePlatformPermission('platform.billing');
  r.get('/plans', async (_req, res) => ok(res, await billing.allPlans()));
  r.post('/plans', canBill, validateBody(planSchema), async (req, res) =>
    ok(res, await billing.savePlan(req.body as PlanInput)),
  );
  r.patch('/plans/:id', canBill, validateBody(planSchema), async (req, res) =>
    ok(res, await billing.savePlan(req.body as PlanInput, String(req.params.id))),
  );
  r.put('/organizations/:id/plan', canBill, validateBody(assignPlanSchema), async (req, res) =>
    ok(res, await billing.assignPlan(String(req.params.id), (req.body as { planId: string }).planId)),
  );

  const canMail = requirePlatformPermission('platform.mail');
  r.get('/mail', canMail, mail.status);
  r.get('/mail/callback', canMail, mail.callback);
  r.post('/mail/connect', canMail, mail.connect);
  r.post('/mail/test', canMail, mail.test);
  r.post('/mail/disconnect', canMail, mail.disconnect);
  return r;
}
