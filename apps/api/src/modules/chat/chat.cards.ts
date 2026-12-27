/** Issue cards: an issue link in a message shows the issue to readers who may see it, only. */
import { issueKey, type ChatMessageDto } from '@work/shared';
import { prisma } from '../../lib/prisma';
import { visibleProjectIds, type Viewer } from '../notifications/notifications.access';

const LINK = /\/issues\/([A-Za-z][A-Za-z0-9]{0,15})-(\d{1,9})\b/g;
const PER_MESSAGE = 3;

export const issueRefs = (text: string): string[] =>
  [...new Set([...text.matchAll(LINK)].map((m) => `${m[1]!.toUpperCase()}-${m[2]}`))].slice(
    0,
    PER_MESSAGE,
  );

/** Adds `cards` to the messages that link issues. Looked up on every read, never stored. */
export async function withCards(
  organizationId: string,
  viewer: Viewer,
  messages: ChatMessageDto[],
  textOf: Map<string, string>,
): Promise<ChatMessageDto[]> {
  const refs = new Map(
    messages.filter((m) => !m.deleted).map((m) => [m.id, issueRefs(textOf.get(m.id) ?? '')]),
  );
  const wanted = [...new Set([...refs.values()].flat())];
  if (wanted.length === 0) return messages;

  const rows = await prisma.issue.findMany({
    where: {
      organizationId,
      deletedAt: null,
      OR: wanted.map((ref) => {
        const [key, number] = ref.split('-');
        return { number: Number(number), project: { key: key! } };
      }),
    },
    select: {
      number: true,
      title: true,
      projectId: true,
      project: { select: { key: true } },
      status: { select: { name: true } },
    },
  });
  const visible = await visibleProjectIds(
    organizationId,
    viewer,
    rows.map((r) => r.projectId),
  );
  const cards = new Map(
    rows
      .filter((r) => visible.has(r.projectId))
      .map((r) => {
        const key = issueKey(r.project.key, r.number);
        return [key, { key, title: r.title, status: r.status.name }] as const;
      }),
  );
  return messages.map((m) => {
    const found = (refs.get(m.id) ?? []).flatMap((ref) => cards.get(ref) ?? []);
    return found.length > 0 ? { ...m, cards: found } : m;
  });
}
