'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Webhook } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { webhooksApi, webhookSettingsKey, webhooksKey, type WebhookDto } from './api';
import { DeliveriesDialog } from './deliveries-dialog';
import { EVENT_LABELS, WEBHOOK_STATUS } from './model';
import { WebhookDialog } from './webhook-dialog';

const messageOf = (err: unknown) =>
  err instanceof Error ? err.message : 'Something went wrong. Try again.';

type Open =
  | { kind: 'create' }
  | { kind: 'edit' | 'log' | 'delete'; webhook: WebhookDto }
  | { kind: 'turn-off' }
  | null;

/** For owners and admins only. The Integrations screen shows it to nobody else. */
export function WebhooksCard() {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<Open>(null);

  const settings = useQuery({
    queryKey: webhookSettingsKey(organization.id),
    queryFn: () => webhooksApi.settings(organization.id),
  });
  const list = useQuery({
    queryKey: webhooksKey(organization.id),
    queryFn: () => webhooksApi.list(organization.id),
  });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: webhooksKey(organization.id) });

  const save = useMutation({
    mutationFn: (enabled: boolean) => webhooksApi.saveSettings(organization.id, enabled),
    onSuccess: (saved) => queryClient.setQueryData(webhookSettingsKey(organization.id), saved),
  });
  const act = useMutation({
    mutationFn: ({ action, id }: { action: 'pause' | 'resume' | 'test'; id: string }): Promise<unknown> =>
      webhooksApi[action](organization.id, id),
    onSuccess: (_result, { action }) => {
      if (action === 'test') toast.success('Test event queued. See Deliveries.');
      void refresh();
    },
    onError: (err) => toast.error(messageOf(err)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => webhooksApi.remove(organization.id, id),
    onSuccess: refresh,
  });

  const enabled = settings.data?.enabled;
  const error = settings.error ?? list.error;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Webhooks</CardTitle>
        <CardDescription>
          Send events to Zapier, Make, n8n or your own app.{' '}
          <Link
            href={workspacePath(organization.slug, '/integrations/webhooks')}
            className="text-link hover:underline"
          >
            How to check a signature
          </Link>
          .
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <Alert variant="error">{messageOf(error)}</Alert>}
        {(settings.isPending || list.isPending) && <LoadingState />}

        {enabled !== undefined && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-[13px] font-semibold">
              Sending
              <Badge tone={enabled ? 'success' : 'neutral'}>{enabled ? 'On' : 'Off'}</Badge>
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={save.isPending}
                onClick={() =>
                  enabled
                    ? setOpen({ kind: 'turn-off' })
                    : save.mutate(true, { onError: (err) => toast.error(messageOf(err)) })
                }
              >
                {enabled ? 'Turn off webhooks' : 'Turn on webhooks'}
              </Button>
              {enabled && <Button onClick={() => setOpen({ kind: 'create' })}>Add webhook</Button>}
            </div>
          </div>
        )}

        {list.data?.length === 0 && <EmptyState icon={Webhook} title="No webhooks yet" />}
        {list.data && list.data.length > 0 && (
          <ul className="divide-y divide-border-strong">
            {list.data.map((w) => (
              <li key={w.id} className="space-y-2 py-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="break-all font-medium">{w.name}</span>
                    <Badge tone={WEBHOOK_STATUS[w.status].tone}>
                      {WEBHOOK_STATUS[w.status].label}
                    </Badge>
                  </div>
                  <p className="break-all font-mono text-[12px] text-muted-foreground">{w.url}</p>
                  <p className="text-[12px] text-muted-foreground">
                    {`${w.events.map((e) => EVENT_LABELS[e]).join(', ')}. `}
                    {w.project ? `Only ${w.project.key} ${w.project.name}.` : 'All visible projects.'}
                    {` Added by ${w.createdBy?.name ?? 'a former member'}.`}
                    {w.consecutiveFailures > 0
                      ? ` Failed ${w.consecutiveFailures} times in a row.`
                      : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => setOpen({ kind: 'log', webhook: w })}>
                    Deliveries
                  </Button>
                  {w.status === 'active' && (
                    <>
                      <Button
                        variant="secondary"
                        disabled={act.isPending || !enabled}
                        onClick={() => act.mutate({ action: 'test', id: w.id })}
                      >
                        Send test event
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={act.isPending}
                        onClick={() => act.mutate({ action: 'pause', id: w.id })}
                      >
                        Pause
                      </Button>
                    </>
                  )}
                  {w.status === 'paused' && (
                    <Button
                      variant="secondary"
                      disabled={act.isPending}
                      onClick={() => act.mutate({ action: 'resume', id: w.id })}
                    >
                      Resume
                    </Button>
                  )}
                  {w.status !== 'disabled' && (
                    <Button variant="secondary" onClick={() => setOpen({ kind: 'edit', webhook: w })}>
                      Edit
                    </Button>
                  )}
                  <Button variant="secondary" onClick={() => setOpen({ kind: 'delete', webhook: w })}>
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      {open?.kind === 'create' && <WebhookDialog onClose={() => setOpen(null)} />}
      {open?.kind === 'edit' && (
        <WebhookDialog webhook={open.webhook} onClose={() => setOpen(null)} />
      )}
      {open?.kind === 'log' && (
        <DeliveriesDialog webhook={open.webhook} onClose={() => setOpen(null)} />
      )}
      <ConfirmationDialog
        open={open?.kind === 'delete'}
        onOpenChange={(next) => !next && setOpen(null)}
        title="Delete webhook?"
        description="Its delivery log is deleted too. This cannot be undone."
        confirmLabel="Delete"
        onConfirm={async () => {
          if (open?.kind === 'delete') await remove.mutateAsync(open.webhook.id);
        }}
      />
      <ConfirmationDialog
        open={open?.kind === 'turn-off'}
        onOpenChange={(next) => !next && setOpen(null)}
        title="Turn off webhooks?"
        description="Nothing is sent until you turn them on again. Events that happen meanwhile are not recorded."
        confirmLabel="Turn off webhooks"
        onConfirm={() => save.mutateAsync(false)}
      />
    </Card>
  );
}
