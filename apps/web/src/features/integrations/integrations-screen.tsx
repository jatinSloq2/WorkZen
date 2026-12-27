'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plug } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { ApiKeysCard } from '@/features/api-keys/api-keys-card';
import { GithubCard } from '@/features/github/github-card';
import { useOrg } from '@/features/organizations/org-context';
import { WebhooksCard } from '@/features/webhooks/webhooks-card';
import { CalendarFeedsCard } from '@/features/calendar-feeds/calendar-feeds-card';
import { formatDateTime } from '@/lib/format';
import { integrationsApi, integrationsKey, type ConnectionDto, type IntegrationKind } from './api';

/** `available` turns true in the phase that ships the connect flow. Never before it works. */
const INTEGRATIONS: Record<IntegrationKind, { name: string; summary: string; available: boolean }> =
  {
    github: {
      name: 'GitHub',
      summary: 'Show the branches and pull requests of each issue.',
      available: true,
    },
    slack: {
      name: 'Slack',
      summary: 'Post blockers, reviews and assignments to a channel.',
      available: false,
    },
    google: { name: 'Google', summary: 'Sign in with a Google account.', available: false },
    email_in: {
      name: 'Email-in',
      summary: 'Turn an email into an issue.',
      available: false,
    },
  };

const STATUS = {
  active: { label: 'Active', tone: 'success' },
  disabled: { label: 'Disabled', tone: 'neutral' },
  error: { label: 'Needs attention', tone: 'danger' },
} as const;

type Pending = { action: 'disable' | 'disconnect'; connection: ConnectionDto };

const messageOf = (err: unknown) =>
  err instanceof Error ? err.message : 'Something went wrong. Try again.';

export function IntegrationsScreen() {
  const { organization, can } = useOrg();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<Pending | null>(null);
  const allowed = can('integrations.manage');

  const overview = useQuery({
    queryKey: integrationsKey(organization.id),
    queryFn: () => integrationsApi.overview(organization.id),
    enabled: allowed,
  });
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: integrationsKey(organization.id) });

  const setEnabled = useMutation({
    mutationFn: (input: { kind: IntegrationKind; enabled: boolean }) =>
      integrationsApi.setEnabled(organization.id, input.kind, input.enabled),
    onSuccess: refresh,
    onError: (err) => toast.error(messageOf(err)),
  });
  // The confirmation dialog stays open and shows the error if this fails.
  const act = useMutation({
    mutationFn: ({ action, connection }: Pending) =>
      integrationsApi[action](organization.id, connection.id),
    onSuccess: refresh,
  });

  if (!allowed) {
    return (
      <PageContainer>
        <PageHeader title="Integrations" />
        <Card>
          <EmptyState
            icon={Plug}
            title="Only owners and admins manage integrations"
            description="Ask an owner or admin of this workspace."
          />
        </Card>
      </PageContainer>
    );
  }

  const data = overview.data;

  return (
    <PageContainer>
      <PageHeader title="Integrations" />

      <GithubCard />
      <ApiKeysCard />
      <WebhooksCard />
      <CalendarFeedsCard />

      {overview.isError && <Alert variant="error">{messageOf(overview.error)}</Alert>}
      {overview.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}

      {data && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            {data.settings.map(({ kind, enabled }) => {
              const info = INTEGRATIONS[kind];
              return (
                <Card key={kind}>
                  <CardHeader>
                    <CardTitle>{info.name}</CardTitle>
                    <CardDescription>{info.summary}</CardDescription>
                  </CardHeader>
                  <CardContent className="flex items-center justify-between gap-3">
                    <Badge tone={enabled ? 'success' : 'neutral'}>
                      {enabled ? 'On' : info.available ? 'Off' : 'Coming later'}
                    </Badge>
                    {(info.available || enabled) && (
                      <Button
                        variant="secondary"
                        disabled={setEnabled.isPending}
                        onClick={() => setEnabled.mutate({ kind, enabled: !enabled })}
                      >
                        {enabled ? `Turn off ${info.name}` : `Turn on ${info.name}`}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Connections</CardTitle>
              <CardDescription>
                Disabling or disconnecting deletes the stored secret.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.connections.length === 0 ? (
                <EmptyState
                  icon={Plug}
                  title="No connections yet"
                  description="Connected services will be listed here."
                />
              ) : (
                <ul className="divide-y divide-border-strong">
                  {data.connections.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{INTEGRATIONS[c.kind].name}</span>
                          <Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge>
                        </div>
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
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <ConfirmationDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={pending?.action === 'disable' ? 'Disable connection?' : 'Disconnect?'}
        description="The stored secret is deleted. To use it again you have to connect again."
        confirmLabel={pending?.action === 'disable' ? 'Disable' : 'Disconnect'}
        onConfirm={async () => {
          if (pending) await act.mutateAsync(pending);
        }}
      />
    </PageContainer>
  );
}
