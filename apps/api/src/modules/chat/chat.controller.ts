import type { Request, Response } from 'express';
import type { ChatMessagesQuery } from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './chat.service';

const id = (req: Request) => String(req.params.conversationId);
const messageId = (req: Request) => String(req.params.messageId);

export async function list(req: Request, res: Response) {
  ok(res, { conversations: await service.list(orgContext(req)) });
}
export async function unread(req: Request, res: Response) {
  ok(res, { unread: await service.unreadTotal(orgContext(req)) });
}
export async function openTeam(req: Request, res: Response) {
  ok(res, {
    conversation: await service.openTeam(orgContext(req), String(req.params.teamId)),
  });
}
export async function startDirect(req: Request, res: Response) {
  ok(res, { conversation: await service.startDirect(orgContext(req), req.body.memberId) });
}
export async function get(req: Request, res: Response) {
  ok(res, { conversation: await service.get(orgContext(req), id(req)) });
}
export async function messages(req: Request, res: Response) {
  const { before } = parsedQuery<ChatMessagesQuery>(req);
  ok(res, await service.messages(orgContext(req), id(req), before));
}
export async function post(req: Request, res: Response) {
  ok(res, { message: await service.post(orgContext(req), id(req), req.body.body) }, 201);
}
export async function edit(req: Request, res: Response) {
  ok(res, {
    message: await service.edit(orgContext(req), id(req), messageId(req), req.body.body),
  });
}
export async function remove(req: Request, res: Response) {
  await service.remove(orgContext(req), id(req), messageId(req));
  ok(res, {});
}
export async function markRead(req: Request, res: Response) {
  await service.markRead(orgContext(req), id(req), req.body.seq);
  ok(res, {});
}
export async function mute(req: Request, res: Response) {
  await service.mute(orgContext(req), id(req), req.body.muted);
  ok(res, {});
}
