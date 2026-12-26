'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { MemberPicker } from '@/features/teams/member-picker';
import { chatApi } from './api';

export function NewMessageDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { organization } = useOrg();
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function start(memberId: string) {
    if (pending) return;
    setPending(true);
    try {
      const chat = await chatApi.startDirect(organization.id, memberId);
      onOpenChange(false);
      router.push(workspacePath(organization.slug, `/chat/${chat.id}`));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start the conversation');
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New message</DialogTitle>
          <DialogDescription>Only you and the person you choose can read it.</DialogDescription>
        </DialogHeader>
        <MemberPicker
          value={null}
          onChange={(m) => void start(m.id)}
          excludeIds={[organization.memberId]}
        />
      </DialogContent>
    </Dialog>
  );
}
