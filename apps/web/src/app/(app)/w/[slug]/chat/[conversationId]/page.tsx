import { HydrationBoundary, QueryClient, dehydrate } from '@tanstack/react-query';
import type { ChatChannelMemberDto, ChatMessagePageDto } from '@work/shared';
import { chatKey } from '@/features/chat/api';
import { ConversationView } from '@/features/chat/conversation-view';
import { serverApi, serverOrganization } from '@/lib/server-api';

export default async function ConversationPage({
  params,
}: {
  params: Promise<{ slug: string; conversationId: string }>;
}) {
  const { slug, conversationId } = await params;
  const org = await serverOrganization(slug);
  const client = new QueryClient();
  // The id comes from the address bar: only a real one is put into an API path.
  if (org && /^[0-9a-f-]{36}$/i.test(conversationId)) {
    const base = `/organizations/${org.id}/chat/conversations/${conversationId}`;
    const [page, members] = await Promise.all([
      serverApi<ChatMessagePageDto>(`${base}/messages`),
      serverApi<{ members: ChatChannelMemberDto[] }>(`${base}/members`),
    ]);
    if (members) {
      client.setQueryData([...chatKey(org.id), 'members', conversationId], members.members);
    }
    if (page) {
      client.setQueryData([...chatKey(org.id), 'messages', conversationId], {
        pages: [page],
        pageParams: [undefined],
      });
    }
  }
  return (
    <HydrationBoundary state={dehydrate(client)}>
      <ConversationView key={conversationId} id={conversationId} />
    </HydrationBoundary>
  );
}
