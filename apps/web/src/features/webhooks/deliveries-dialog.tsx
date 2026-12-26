'use client';

import { useQuery } from '@tanstack/react-query';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateTime } from '@/lib/format';
import { Send } from 'lucide-react';
import { deliveriesKey, webhooksApi, type WebhookDto } from './api';
import { DELIVERY_STATUS, eventLabel } from './model';

/** The last 100 deliveries. Refreshes while it is open, so a test event is seen arriving. */
export function DeliveriesDialog({ webhook, onClose }: { webhook: WebhookDto; onClose: () => void }) {
  const { organization } = useOrg();
  const log = useQuery({
    queryKey: deliveriesKey(organization.id, webhook.id),
    queryFn: () => webhooksApi.deliveries(organization.id, webhook.id),
    refetchInterval: 5_000,
  });
  const zone = organization.timezone;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="break-all">Deliveries: {webhook.name}</DialogTitle>
          <DialogDescription>The last 100, newest first.</DialogDescription>
        </DialogHeader>
        {log.isError && <Alert variant="error">{log.error.message}</Alert>}
        {log.isPending && <LoadingState />}
        {log.data?.length === 0 && <EmptyState icon={Send} title="Nothing sent yet" />}
        <ul className="divide-y divide-border-strong">
          {log.data?.map((d) => (
            <li key={d.id} className="space-y-0.5 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{eventLabel(d.type)}</span>
                <Badge tone={DELIVERY_STATUS[d.status].tone}>{DELIVERY_STATUS[d.status].label}</Badge>
                {d.responseStatus !== null && (
                  <code className="font-mono text-[12px]">{d.responseStatus}</code>
                )}
              </div>
              <p className="text-[12px] text-muted-foreground">
                {`${formatDateTime(d.createdAt, zone)}. Attempts: ${d.attempts}.`}
                {d.nextAttemptAt && d.attempts > 0
                  ? ` Next try ${formatDateTime(d.nextAttemptAt, zone)}.`
                  : ''}
              </p>
              {d.error && <p className="break-words text-[12px] text-danger">{d.error}</p>}
              {d.responseBody && (
                <p className="line-clamp-3 break-all font-mono text-[12px] text-muted-foreground">
                  {d.responseBody}
                </p>
              )}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
