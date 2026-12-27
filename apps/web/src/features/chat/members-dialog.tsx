'use client';

import { useQuery } from '@tanstack/react-query';
import type { ChatConversationDto } from '@work/shared';
import { useState } from 'react';
import { toast } from 'sonner';
import { LoadingState } from '@/components/layout/states';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useOrg } from '@/features/organizations/org-context';
import { MemberPicker } from '@/features/teams/member-picker';
import { chatApi, chatKey } from './api';

/** Who is in a conversation. A channel can be changed by its creator and the owner. */
export function MembersDialog({
  conversation,
  open,
  onOpenChange,
}: {
  conversation: ChatConversationDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { organization } = useOrg();
  const [adding, setAdding] = useState(false);
  const members = useQuery({
    queryKey: [...chatKey(organization.id), 'members', conversation.id],
    queryFn: () => chatApi.members(organization.id, conversation.id),
    enabled: open,
  });

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      await members.refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong');
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Members of {conversation.title}</DialogTitle>
          <DialogDescription>
            {conversation.canManage
              ? 'People who are removed keep the earlier messages but get no new ones.'
              : 'The people in this conversation.'}
          </DialogDescription>
        </DialogHeader>
        {members.isPending ? (
          <LoadingState label="Loading members" />
        ) : (
          <ul className="max-h-48 space-y-1 overflow-y-auto">
            {members.data?.map((m) => (
              <li key={m.memberId} className="flex min-h-9 items-center gap-2 text-[13px]">
                <Avatar name={m.name} size="sm" />
                <span className="min-w-0 flex-1 truncate">{m.name}</span>
                {conversation.canManage && m.memberId !== organization.memberId && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      void run(() =>
                        chatApi.removeMember(organization.id, conversation.id, m.memberId),
                      )
                    }
                  >
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {conversation.canManage &&
          (adding ? (
            <MemberPicker
              value={null}
              excludeIds={members.data?.map((m) => m.memberId) ?? []}
              onChange={(m) => {
                setAdding(false);
                void run(() => chatApi.addMember(organization.id, conversation.id, m.id));
              }}
            />
          ) : (
            <Button variant="secondary" onClick={() => setAdding(true)}>
              Add someone
            </Button>
          ))}
      </DialogContent>
    </Dialog>
  );
}
