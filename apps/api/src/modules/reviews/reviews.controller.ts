import type { Request, Response } from 'express';
import type { DecideReviewInput, SubmitReviewInput } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import * as service from './reviews.service';

const issueRef = (req: Request) => String(req.params.issueRef);

export async function panel(req: Request, res: Response) {
  ok(res, { review: await service.panel(orgContext(req), issueRef(req)) });
}
export async function submit(req: Request, res: Response) {
  const review = await service.submit(orgContext(req), issueRef(req), req.body as SubmitReviewInput);
  ok(res, { review }, 201);
}
export async function decide(req: Request, res: Response) {
  const review = await service.decide(orgContext(req), issueRef(req), req.body as DecideReviewInput);
  ok(res, { review }, 201);
}
