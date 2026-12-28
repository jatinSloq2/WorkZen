import type { Request, Response } from 'express';
import type {
  ChatFileQuery,
  ChatMessageInput,
  ChatMessagesQuery,
  CreateChannelInput,
} from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as extras from './chat.extras';
import * as service from './chat.service';

const id = (req: Request) => String(req.params.conversationId);
const messageId = (req: Request) => String(req.params.messageId);

export async function list(req: Request, res: Response) {
  ok(res, { conversations: await service.list(orgContext(req)) });
}
export async function unread(req: Request, res: Response) {
  ok(res, await service.unreadSummary(orgContext(req)));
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
  const input = req.body as ChatMessageInput;
  ok(res, { message: await service.post(orgContext(req), id(req), input) }, 201);
}
export async function search(req: Request, res: Response) {
  ok(res, await extras.search(orgContext(req), parsedQuery<{ q: string }>(req).q));
}
export async function typing(req: Request, res: Response) {
  await extras.typing(orgContext(req), id(req));
  ok(res, {});
}
export async function readBy(req: Request, res: Response) {
  ok(res, await extras.readBy(orgContext(req), id(req), messageId(req)));
}
export async function getDigest(req: Request, res: Response) {
  ok(res, await extras.getDigest(orgContext(req)));
}
export async function setDigest(req: Request, res: Response) {
  ok(res, await extras.setDigest(orgContext(req), (req.body as { enabled: boolean }).enabled));
}
export async function postFile(req: Request, res: Response) {
  const message = await service.postFile(orgContext(req), id(req), parsedQuery<ChatFileQuery>(req), {
    contentType: req.get('content-type'),
    body: req.body,
  });
  ok(res, { message }, 201);
}
export async function file(req: Request, res: Response) {
  const { url } = await service.fileLink(orgContext(req), id(req), messageId(req));
  // Shorter than the link's own life, so a cached redirect never points at an expired link.
  res.setHeader('Cache-Control', 'private, max-age=60');
  res.redirect(302, url);
}
export async function react(req: Request, res: Response) {
  ok(res, {
    message: await service.react(orgContext(req), id(req), messageId(req), req.body),
  });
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
  ok(res, await service.markRead(orgContext(req), id(req), req.body.seq));
}
export async function mute(req: Request, res: Response) {
  await service.mute(orgContext(req), id(req), req.body.muted);
  ok(res, {});
}

export async function openProject(req: Request, res: Response) {
  ok(res, {
    conversation: await service.openProject(orgContext(req), String(req.params.projectId)),
  });
}
export async function publicChannels(req: Request, res: Response) {
  ok(res, { channels: await service.publicChannels(orgContext(req)) });
}
export async function createChannel(req: Request, res: Response) {
  const input = req.body as CreateChannelInput;
  ok(res, { conversation: await service.createChannel(orgContext(req), input) }, 201);
}
export async function join(req: Request, res: Response) {
  ok(res, { conversation: await service.join(orgContext(req), id(req)) });
}
export async function leave(req: Request, res: Response) {
  await service.leave(orgContext(req), id(req));
  ok(res, {});
}
export async function members(req: Request, res: Response) {
  ok(res, { members: await service.members(orgContext(req), id(req)) });
}
export async function addChannelMember(req: Request, res: Response) {
  await service.addChannelMember(orgContext(req), id(req), req.body.memberId);
  ok(res, {});
}
export async function removeChannelMember(req: Request, res: Response) {
  await service.removeChannelMember(orgContext(req), id(req), String(req.params.memberId));
  ok(res, {});
}
export async function archive(req: Request, res: Response) {
  await service.archive(orgContext(req), id(req));
  ok(res, {});
}
