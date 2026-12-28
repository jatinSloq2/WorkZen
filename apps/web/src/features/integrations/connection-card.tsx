'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateTime } from '@/lib/format';
import { integrationsApi, integrationsKey, type ConnectionDto } from './api';

const STATUS = {
  active: { label: 'Active', tone: 'success' },
  disabled: { label: 'Disabled', tone: 'neutral' },
  error: { label: 'Needs attention', tone: 'danger' },
} as const;

type Pending = { action: 'disable' | 'disconnect'; connection: ConnectionDto };

/** The on and off switch of a connected service, and its connection. */
export function ConnectionCard({ kind, name }: { kind: 'github' | 'slack'; name: string }) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<Pending | null>(null);
  const overview = useQuery({
    queryKey: integrationsKey(organization.id),
    queryFn: () => integrationsApi.overview(organization.id),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: integrationsKey(organization.id) });
    // The service's own queries depend on the switch.
    void queryClient.invalidateQueries({ queryKey: [kind, organization.id] });
  };
  const setEnabled = useMutation({
    mutationFn: (enabled: boolean) =>
      integrationsApi.setEnabled(organization.id, kind, enabled),
    onSuccess: refresh,
    onError: (err) => toast.error(err.message),
  });
  const act = useMutation({
    mutationFn: ({ action, connection }: Pending) =>
      integrationsApi[action](organization.id, connection.id),
    onSuccess: refresh,
  });

  if (overview.isError) return <Alert variant="error">{overview.error.message}</Alert>;
  const data = overview.data;
  if (!data) return null;
  const enabled = data.settings.some((s) => s.kind === kind && s.enabled);
  const connections = data.connections.filter((c) => c.kind === kind);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Connection</CardTitle>
        <CardDescription>Disabling or disconnecting removes the access.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Badge tone={enabled ? 'success' : 'neutral'}>{enabled ? 'On' : 'Off'}</Badge>
          <Button
            variant="secondary"
            disabled={setEnabled.isPending}
            onClick={() => setEnabled.mutate(!enabled)}
          >
            {enabled ? `Turn off ${name}` : `Turn on ${name}`}
          </Button>
        </div>
        <ul className="divide-y divide-border-strong">
          {connections.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge>
                <p className="text-[12px] text-muted-foreground">
                  {c.createdBy ? `Connected by ${c.createdBy.name}` : 'By a former member'}
                  {` on ${formatDateTime(c.createdAt, organization.timezone)}`}
                  {c.lastUsedAt
                    ? `. Last used ${formatDateTime(c.lastUsedAt, organization.timezone)}`
                    : ''}
                </p>
                {c.lastError && <p className="text-[12px]">{c.lastError}</p>}
              </div>
              {c.status !== 'disabled' && (
                <Button
                  variant="secondary"
                  onClick={() => setPending({ action: 'disable', connection: c })}
                >
                  Disable
                </Button>
              )}
              <Button
                variant="secondary"
                onClick={() => setPending({ action: 'disconnect', connection: c })}
              >
                Disconnect
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
      <ConfirmationDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={pending?.action === 'disable' ? 'Disable connection?' : `Disconnect ${name}?`}
        description={
          pending?.action === 'disable'
            ? 'Nothing is received until you connect again.'
            : kind === 'github'
              ? 'Linked repositories, branches and pull requests are removed from your issues.'
              : 'Every project stops posting and its channel choice is removed.'
        }
        confirmLabel={pending?.action === 'disable' ? 'Disable' : 'Disconnect'}
        onConfirm={async () => {
          if (pending) await act.mutateAsync(pending);
        }}
      />
    </Card>
  );
}
