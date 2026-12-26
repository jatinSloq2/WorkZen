'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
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
import { formatDate, formatDateTime } from '@/lib/format';
import { apiKeysApi, apiKeysKey, apiSettingsKey, type ApiKeyDto, type ApiSettings } from './api';
import { CreateKeyDialog } from './create-key-dialog';
import { keyState, SCOPE_LABELS } from './model';

const STATE = {
  active: { label: 'Active', tone: 'success' },
  expired: { label: 'Expired', tone: 'warning' },
  revoked: { label: 'Revoked', tone: 'neutral' },
} as const;

const messageOf = (err: unknown) =>
  err instanceof Error ? err.message : 'Something went wrong. Try again.';

type TurnOff = 'api' | 'personal';

/**
 * Settings (owners and admins) and the key list. Owners and admins see every key, everyone else
 * their own. Used on the Integrations screen and on the API keys page.
 */
export function ApiKeysCard() {
  const { organization, can } = useOrg();
  const manages = can('integrations.manage');
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiKeyDto | null>(null);
  const [turningOff, setTurningOff] = useState<TurnOff | null>(null);

  const settings = useQuery({
    queryKey: apiSettingsKey(organization.id),
    queryFn: () => apiKeysApi.settings(organization.id),
  });
  const keys = useQuery({
    queryKey: apiKeysKey(organization.id),
    queryFn: () => apiKeysApi.list(organization.id),
  });

  const save = useMutation({
    mutationFn: (next: ApiSettings) => apiKeysApi.saveSettings(organization.id, next),
    onSuccess: (saved) => queryClient.setQueryData(apiSettingsKey(organization.id), saved),
  });
  const change = (next: ApiSettings) =>
    save.mutate(next, { onError: (err) => toast.error(messageOf(err)) });
  const revoke = useMutation({
    mutationFn: (id: string) => apiKeysApi.revoke(organization.id, id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: apiKeysKey(organization.id) }),
  });

  const current = settings.data;
  const mayCreate = Boolean(current?.enabled && (manages || current.personalKeys));
  const page = workspacePath(organization.slug, '/api-keys');
  const error = settings.error ?? keys.error;

  return (
    <Card>
      <CardHeader>
        <CardTitle>API keys</CardTitle>
        <CardDescription>
          Let scripts and other tools work with your data.{' '}
          <Link href={`${page}/help`} className="text-link hover:underline">
            How to use a key
          </Link>
          {' or '}
          <Link href={`${page}/reference`} className="text-link hover:underline">
            read the reference
          </Link>
          .
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <Alert variant="error">{messageOf(error)}</Alert>}
        {(settings.isPending || keys.isPending) && <LoadingState />}

        {current && manages && (
          <div className="space-y-3 border-b border-divider pb-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-[13px] font-semibold">
                Public API
                <Badge tone={current.enabled ? 'success' : 'neutral'}>
                  {current.enabled ? 'On' : 'Off'}
                </Badge>
              </p>
              <Button
                variant="secondary"
                disabled={save.isPending}
                onClick={() =>
                  current.enabled ? setTurningOff('api') : change({ ...current, enabled: true })
                }
              >
                {current.enabled ? 'Turn off the API' : 'Turn on the API'}
              </Button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-[13px] font-semibold">
                Personal read-only keys for members
                <Badge tone={current.personalKeys ? 'success' : 'neutral'}>
                  {current.personalKeys ? 'Allowed' : 'Not allowed'}
                </Badge>
              </p>
              <Button
                variant="secondary"
                disabled={save.isPending}
                onClick={() =>
                  current.personalKeys
                    ? setTurningOff('personal')
                    : change({ ...current, personalKeys: true })
                }
              >
                {current.personalKeys ? 'Stop personal keys' : 'Allow personal keys'}
              </Button>
            </div>
          </div>
        )}

        {current && !current.enabled && (
          <Alert variant="info">
            {manages
              ? 'The API is off. No key works until you turn it on.'
              : 'The API is off. Ask an owner or admin to turn it on.'}
          </Alert>
        )}
        {current?.enabled && !current.personalKeys && !manages && (
          <Alert variant="info">Personal keys are turned off, so your keys do not work.</Alert>
        )}

        {mayCreate && <Button onClick={() => setCreating(true)}>Create key</Button>}

        {keys.data?.length === 0 && <EmptyState icon={KeyRound} title="No API keys yet" />}
        {keys.data && keys.data.length > 0 && (
          <ul className="divide-y divide-border-strong">
            {keys.data.map((k) => {
              const state = keyState(k);
              const zone = organization.timezone;
              return (
                <li key={k.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="break-all font-medium">{k.name}</span>
                      <code className="font-mono text-[12px] text-muted-foreground">
                        {k.prefix}…
                      </code>
                      <Badge tone={STATE[state].tone}>{STATE[state].label}</Badge>
                    </div>
                    <p className="text-[12px] text-muted-foreground">
                      {k.scopes.map((s) => SCOPE_LABELS[s]).join(', ')}
                      {`. ${k.project ? `Only ${k.project.key} ${k.project.name}` : 'All visible projects'}.`}
                    </p>
                    <p className="text-[12px] text-muted-foreground">
                      {`Created by ${k.createdBy?.name ?? 'a former member'} on ${formatDate(k.createdAt, zone)}. `}
                      {k.lastUsedAt
                        ? `Last used ${formatDateTime(k.lastUsedAt, zone)}. `
                        : 'Never used. '}
                      {k.expiresAt ? `Expiry date ${formatDate(k.expiresAt, zone)}.` : 'No expiry.'}
                    </p>
                  </div>
                  {!k.revokedAt && (
                    <Button variant="secondary" onClick={() => setRevoking(k)}>
                      Revoke
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>

      {creating && <CreateKeyDialog onClose={() => setCreating(false)} />}

      <ConfirmationDialog
        open={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
        title={`Revoke ${revoking?.name ?? 'key'}?`}
        description="Anything using this key stops working at once. This cannot be undone."
        confirmLabel="Revoke key"
        onConfirm={async () => {
          if (revoking) await revoke.mutateAsync(revoking.id);
        }}
      />
      <ConfirmationDialog
        open={turningOff !== null}
        onOpenChange={(open) => !open && setTurningOff(null)}
        title={turningOff === 'api' ? 'Turn off the API?' : 'Stop personal keys?'}
        description={
          turningOff === 'api'
            ? 'Every key stops working at once. Keys are kept and work again if you turn it on.'
            : 'Keys made by people who are not owners or admins stop working until you allow them again.'
        }
        confirmLabel={turningOff === 'api' ? 'Turn off the API' : 'Stop personal keys'}
        onConfirm={async () => {
          if (current && turningOff) {
            await save.mutateAsync(
              turningOff === 'api'
                ? { ...current, enabled: false }
                : { ...current, personalKeys: false },
            );
          }
        }}
      />
    </Card>
  );
}
