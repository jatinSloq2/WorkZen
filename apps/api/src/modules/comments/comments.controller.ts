import type { Request, Response } from 'express';
import type {
  CommentListQuery,
  CreateCommentInput,
  MentionableQuery,
  UpdateCommentInput,
} from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './comments.service';

const issueRef = (req: Request) => String(req.params.issueRef);
const commentId = (req: Request) => String(req.params.commentId);

export async function list(req: Request, res: Response) {
  ok(res, await service.list(orgContext(req), issueRef(req), parsedQuery<CommentListQuery>(req)));
}
export async function create(req: Request, res: Response) {
  const comment = await service.create(orgContext(req), issueRef(req), req.body as CreateCommentInput);
  ok(res, { comment }, 201);
}
export async function update(req: Request, res: Response) {
  const input = req.body as UpdateCommentInput;
  ok(res, { comment: await service.update(orgContext(req), issueRef(req), commentId(req), input) });
}
export async function remove(req: Request, res: Response) {
  await service.remove(orgContext(req), issueRef(req), commentId(req));
  ok(res, { deleted: true });
}
export async function history(req: Request, res: Response) {
  ok(res, { versions: await service.history(orgContext(req), issueRef(req), commentId(req)) });
}
export async function mentionable(req: Request, res: Response) {
  ok(res, {
    people: await service.mentionable(orgContext(req), issueRef(req), parsedQuery<MentionableQuery>(req)),
  });
}
