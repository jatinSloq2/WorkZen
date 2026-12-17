import type { Request, Response } from 'express';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import * as service from './subscriptions.service';

const ref = (req: Request) => String(req.params.issueRef);

export async function get(req: Request, res: Response) {
  ok(res, { subscription: await service.get(orgContext(req), ref(req)) });
}
export async function subscribe(req: Request, res: Response) {
  ok(res, { subscription: await service.subscribe(orgContext(req), ref(req)) });
}
export async function unsubscribe(req: Request, res: Response) {
  ok(res, { subscription: await service.unsubscribe(orgContext(req), ref(req)) });
}
