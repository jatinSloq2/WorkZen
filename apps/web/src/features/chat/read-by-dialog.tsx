'use client';

import { useQuery } from '@tanstack/react-query';
import { LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useOrg } from '@/features/organizations/org-context';
import { chatApi } from './api';

const GROUPS = [
  { key: 'read', label: 'Read by' },
  { key: 'delivered', label: 'Delivered to' },
  { key: 'waiting', label: 'Not delivered yet' },
] as const;

export function ReadByDialog({
  conversationId,
  messageId,
  onClose,
}: {
  conversationId: string;
  messageId: string;
  onClose: () => void;
}) {
  const { organization } = useOrg();
  const query = useQuery({
    queryKey: ['chat-read-by', organization.id, messageId],
    queryFn: () => chatApi.readBy(organization.id, conversationId, messageId),
    staleTime: 0,
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Message info</DialogTitle>
          <DialogDescription>Who has seen your message so far.</DialogDescription>
        </DialogHeader>
        {query.isPending && <LoadingState />}
        {query.isError && <Alert variant="error">{query.error.message}</Alert>}
        {query.data &&
          GROUPS.map(
            ({ key, label }) =>
              query.data[key].length > 0 && (
                <section key={key} className="mb-3">
                  <h3 className="text-xs font-semibold text-subtle">{label}</h3>
                  <p className="text-[13px]">{query.data[key].join(', ')}</p>
                </section>
              ),
          )}
      </DialogContent>
    </Dialog>
  );
}
