import express, { Router } from 'express';
import { changePlanSchema, paymentListQuerySchema } from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as c from './billing.controller';

/**
 * Under /organizations/:orgId/billing (authentication and the tenant gate already ran).
 * Reading the plan is for owners and admins. Spending money or changing the plan is the owner's alone.
 */
export function createBillingRouter() {
  const r = Router({ mergeParams: true });

  // Every member may see what the plans are; they carry no workspace data.
  r.get('/plans', c.plans);
  r.get('/', requirePermission('members.manage'), c.overview);

  r.post('/checkout', validateBody(changePlanSchema), requirePermission('billing.manage'), c.checkout);
  r.post('/cancel', requirePermission('billing.manage'), c.cancel);
  r.post('/resume', requirePermission('billing.manage'), c.resume);

  const paymentList = [
    requirePermission('billing.manage'),
    validateQuery(paymentListQuerySchema),
    c.payments,
  ];
  r.get('/payments', ...paymentList);
  // The provider invoice references are on the payment history, so this is the same list.
  r.get('/invoices', ...paymentList);
  return r;
}

/**
 * The provider's webhook, mounted in app.ts BEFORE express.json() so this one route gets the raw
 * bytes the signature is computed over. No other route is affected.
 */
export function createBillingWebhookRouter() {
  const r = Router();
  r.post('/', express.raw({ type: () => true, limit: '256kb' }), c.webhook);
  return r;
}
