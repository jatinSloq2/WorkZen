'use client';

import { MessagesSquare } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { chatApi } from './api';

/** Opens a team's chat from the team page. Show it to the team's members only. */
export function TeamChatButton({ teamId }: { teamId: string }) {
  const { organization } = useOrg();
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function open() {
    setPending(true);
    try {
      const chat = await chatApi.openTeam(organization.id, teamId);
      router.push(workspacePath(organization.slug, `/chat/${chat.id}`));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not open the chat');
      setPending(false);
    }
  }

  return (
    <Button variant="secondary" loading={pending} onClick={() => void open()}>
      <MessagesSquare className="size-4" aria-hidden /> Chat
    </Button>
  );
}
