'use client';

import type { ChatConversationDto } from '@work/shared';
import { MessagesSquare } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { chatApi } from './api';

function OpenChatButton({ load }: { load: (orgId: string) => Promise<ChatConversationDto> }) {
  const { organization } = useOrg();
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function open() {
    setPending(true);
    try {
      const chat = await load(organization.id);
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

/** Opens a team's chat. Show it to the team's members and the workspace owner. */
export function TeamChatButton({ teamId }: { teamId: string }) {
  return <OpenChatButton load={(orgId) => chatApi.openTeam(orgId, teamId)} />;
}

/** Opens a project's channel. Anyone who can see the project can see it. */
export function ProjectChatButton({ projectId }: { projectId: string }) {
  return <OpenChatButton load={(orgId) => chatApi.openProject(orgId, projectId)} />;
}
