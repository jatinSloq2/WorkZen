import { HydrationBoundary, QueryClient, dehydrate } from '@tanstack/react-query';
import type { Metadata } from 'next';
import type { ChatConversationDto } from '@work/shared';
import { chatKey } from '@/features/chat/api';
import { ChatScreen } from '@/features/chat/chat-screen';
import { serverApi, serverOrganization } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Chat' };

/** The list is fetched on the server once, and stays while conversations are switched. */
export default async function ChatLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const org = await serverOrganization(slug);
  const client = new QueryClient();
  if (org) {
    const data = await serverApi<{ conversations: ChatConversationDto[] }>(
      `/organizations/${org.id}/chat/conversations`,
    );
    if (data) client.setQueryData([...chatKey(org.id), 'list'], data.conversations);
  }
  return (
    <HydrationBoundary state={dehydrate(client)}>
      <ChatScreen>{children}</ChatScreen>
    </HydrationBoundary>
  );
}
