import type { Request, Response } from 'express';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import * as service from './reactions.service';

const ref = (req: Request) => String(req.params.issueRef);

export async function listForIssue(req: Request, res: Response) {
  ok(res, { reactions: await service.listForIssue(orgContext(req), ref(req)) });
}

const handler = (on: boolean) => async (req: Request, res: Response) => {
  const commentId = req.params.commentId === undefined ? undefined : String(req.params.commentId);
  const reactions = await service.react(
    orgContext(req),
    ref(req),
    commentId,
    String(req.params.emoji),
    on,
  );
  ok(res, { reactions });
};
export const add = handler(true);
export const remove = handler(false);
