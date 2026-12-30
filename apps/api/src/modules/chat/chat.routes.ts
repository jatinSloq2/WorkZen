import express, { Router } from 'express';
import {
  ATTACHMENT_MAX_BYTES,
  chatFileQuerySchema,
  chatReactionSchema,
  chatSearchQuerySchema,
  chatDigestSchema,
  channelMemberSchema,
  chatMessageSchema,
  chatMessagesQuerySchema,
  createChannelSchema,
  markChatReadSchema,
  muteChatSchema,
  startDirectChatSchema,
} from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import type { Limiters } from '../../middleware/rate-limit';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as c from './chat.controller';

/**
 * Mounted at /organizations/:orgId/chat, after the tenant gate. Which conversations a person may
 * read is decided in the service from team membership, never from their workspace role.
 */
export function createChatRouter(limit: Limiters) {
  const r = Router({ mergeParams: true });
  const post = requirePermission('chat.post');
  const one = '/conversations/:conversationId';

  r.get('/conversations', c.list);
  r.get('/unread', c.unread);
  r.get('/search', limit.chatSearch, validateQuery(chatSearchQuerySchema), c.search);
  r.get('/digest', c.getDigest);
  r.put('/digest', validateBody(chatDigestSchema), c.setDigest);
  r.get('/teams/:teamId', c.openTeam);
  r.post('/direct', post, validateBody(startDirectChatSchema), c.startDirect);
  r.get('/projects/:projectId', c.openProject);
  r.get('/channels', c.publicChannels);
  r.post(
    '/channels',
    requirePermission('chat.channels.create'),
    validateBody(createChannelSchema),
    c.createChannel,
  );
  r.get(one, c.get);
  r.post(`${one}/join`, c.join);
  r.post(`${one}/leave`, c.leave);
  r.post(`${one}/archive`, c.archive);
  r.get(`${one}/members`, c.members);
  r.post(`${one}/members`, validateBody(channelMemberSchema), c.addChannelMember);
  r.delete(`${one}/members/:memberId`, c.removeChannelMember);
  r.get(`${one}/messages`, validateQuery(chatMessagesQuerySchema), c.messages);
  r.post(`${one}/messages`, post, limit.chatPost, validateBody(chatMessageSchema), c.post);
  r.patch(
    `${one}/messages/:messageId`,
    post,
    limit.chatPost,
    validateBody(chatMessageSchema),
    c.edit,
  );
  r.delete(`${one}/messages/:messageId`, post, c.remove);
  r.post(
    `${one}/files`,
    post,
    limit.chatPost,
    validateQuery(chatFileQuerySchema),
    express.raw({ type: () => true, limit: ATTACHMENT_MAX_BYTES }),
    c.postFile,
  );
  r.get(`${one}/messages/:messageId/file`, c.file);
  r.put(
    `${one}/messages/:messageId/reactions`,
    post,
    limit.chatPost,
    validateBody(chatReactionSchema),
    c.react,
  );
  r.post(`${one}/typing`, post, c.typing);
  r.get(`${one}/messages/:messageId/read-by`, c.readBy);
  r.post(`${one}/read`, validateBody(markChatReadSchema), c.markRead);
  r.put(`${one}/mute`, validateBody(muteChatSchema), c.mute);
  return r;
}
