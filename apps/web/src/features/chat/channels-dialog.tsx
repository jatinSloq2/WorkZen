'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { chatApi, chatKey } from './api';

/** Browse and join public channels, and create public or private ones. */
export function ChannelsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { organization, can } = useOrg();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [isPrivate, setPrivate] = useState(false);
  const [pending, setPending] = useState(false);
  const channels = useQuery({
    queryKey: [...chatKey(organization.id), 'channels'],
    queryFn: () => chatApi.channels(organization.id),
    enabled: open,
  });

  async function go(action: () => Promise<{ id: string }>) {
    setPending(true);
    try {
      const chat = await action();
      await queryClient.invalidateQueries({ queryKey: chatKey(organization.id) });
      setName('');
      onOpenChange(false);
      router.push(workspacePath(organization.slug, `/chat/${chat.id}`));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Channels</DialogTitle>
          <DialogDescription>Anyone in the workspace can join a public channel.</DialogDescription>
        </DialogHeader>
        <ul className="max-h-56 space-y-1 overflow-y-auto">
          {channels.data?.length === 0 && (
            <li className="text-[13px] text-muted-foreground">No public channels yet.</li>
          )}
          {channels.data?.map((c) => (
            <li key={c.id} className="flex min-h-9 items-center gap-2 text-[13px]">
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              <Badge>
                {c.memberCount} {c.memberCount === 1 ? 'member' : 'members'}
              </Badge>
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() =>
                  void go(async () =>
                    c.joined ? { id: c.id } : chatApi.join(organization.id, c.id),
                  )
                }
              >
                {c.joined ? 'Open' : 'Join'}
              </Button>
            </li>
          ))}
        </ul>
        {can('chat.channels.create') && (
          <div className="space-y-2 border-t border-divider pt-3">
            <Input
              aria-label="New channel name"
              placeholder="New channel name"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <div className="flex items-center gap-2">
              <Checkbox
                id="channel-private"
                checked={isPrivate}
                onCheckedChange={(v) => setPrivate(v === true)}
              />
              <Label htmlFor="channel-private">Private: only people you add can see it</Label>
            </div>
            <Button
              loading={pending}
              disabled={name.trim() === ''}
              onClick={() =>
                void go(() =>
                  chatApi.createChannel(organization.id, {
                    name: name.trim(),
                    visibility: isPrivate ? 'private' : 'public',
                  }),
                )
              }
            >
              Create channel
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
