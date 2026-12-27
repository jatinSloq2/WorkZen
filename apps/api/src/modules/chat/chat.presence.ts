/** Online and last seen, kept on the user and told only to people they have a direct chat with. */
import { publishChatPush } from '../../jobs/queues';
import { prisma } from '../../lib/prisma';

async function tellPartners(userId: string, online: boolean, at: Date) {
  const mine = await prisma.organizationMember.findMany({
    where: { userId },
    select: { id: true },
  });
  const ids = mine.map((m) => m.id);
  const chats = await prisma.chatConversation.findMany({
    where: {
      kind: 'direct',
      lastSeq: { gt: 0 },
      OR: [{ memberAId: { in: ids } }, { memberBId: { in: ids } }],
    },
    select: {
      id: true,
      organizationId: true,
      memberA: { select: { userId: true } },
      memberB: { select: { userId: true } },
    },
  });
  await Promise.all(
    chats.map((c) => {
      const partner = c.memberA?.userId === userId ? c.memberB?.userId : c.memberA?.userId;
      if (!partner) return undefined;
      return publishChatPush({
        organizationId: c.organizationId,
        conversationId: c.id,
        onlyUserId: partner,
        presence: { online, lastSeenAt: at.toISOString() },
      });
    }),
  );
}

async function set(userId: string, online: boolean) {
  const at = new Date();
  const changed = await prisma.user.updateMany({
    where: { id: userId, online: !online },
    data: { online, lastSeenAt: at },
  });
  if (changed.count > 0) await tellPartners(userId, online, at);
  else await prisma.user.updateMany({ where: { id: userId }, data: { lastSeenAt: at } });
}

export const userOnline = (userId: string) => set(userId, true);
export const userOffline = (userId: string) => set(userId, false);
