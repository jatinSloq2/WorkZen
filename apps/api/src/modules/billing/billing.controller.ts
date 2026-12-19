import type { Request, Response } from 'express';
import type { ChangePlanInput, PaymentListQuery } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './billing.service';
import * as webhooks from './billing.webhooks';

export async function plans(_req: Request, res: Response) {
  ok(res, { plans: await service.plans() });
}

export async function overview(req: Request, res: Response) {
  ok(res, await service.overview(orgContext(req)));
}

export async function checkout(req: Request, res: Response) {
  const { planCode } = req.body as ChangePlanInput;
  ok(res, await service.startCheckout(orgContext(req), planCode), 201);
}

export async function cancel(req: Request, res: Response) {
  ok(res, await service.cancel(orgContext(req)));
}

export async function resume(req: Request, res: Response) {
  ok(res, await service.resume(orgContext(req)));
}

export async function payments(req: Request, res: Response) {
  ok(res, await service.listPayments(orgContext(req), parsedQuery<PaymentListQuery>(req)));
}

/** Public. No session: the signature over the raw body is the credential. */
export async function webhook(req: Request, res: Response) {
  const { duplicate } = await webhooks.receive(req.body, req.headers);
  ok(res, { received: true, duplicate });
}
