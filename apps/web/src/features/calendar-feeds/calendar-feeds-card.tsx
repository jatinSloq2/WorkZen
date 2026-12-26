'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ConfirmationDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateTime } from '@/lib/format';
import { calendarApi, calendarKey, type FeedKind } from './api';

const FEEDS: { kind: FeedKind; name: string; summary: string }[] = [
  { kind: 'my_due', name: 'My due dates', summary: 'Open issues assigned to you.' },
  { kind: 'my_time_off', name: 'My time off', summary: 'Your approved and waiting requests.' },
  { kind: 'team_time_off', name: 'Team time off', summary: 'Who is away, without the reason.' },
  { kind: 'holidays', name: 'Company holidays', summary: 'The holidays that apply to you.' },
];

const messageOf = (err: unknown) =>
  err instanceof Error ? err.message : 'Something went wrong. Try again.';

type Confirm = { action: 'replace' | 'revoke'; kind: FeedKind } | { action: 'off' } | null;

export function CalendarFeedsCard() {
  const { organization, can } = useOrg();
  const manages = can('integrations.manage');
  const queryClient = useQueryClient();
  const [link, setLink] = useState<string>();
  const [confirm, setConfirm] = useState<Confirm>(null);

  const overview = useQuery({
    queryKey: calendarKey(organization.id),
    queryFn: () => calendarApi.overview(organization.id),
  });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: calendarKey(organization.id) });

  const save = useMutation({
    mutationFn: (enabled: boolean) => calendarApi.saveSettings(organization.id, enabled),
    onSuccess: refresh,
  });
  const create = useMutation({
    mutationFn: (kind: FeedKind) => calendarApi.create(organization.id, kind),
    // The answer holds the secret link, so it must not stay in the mutation cache.
    gcTime: 0,
    onSuccess: (result) => {
      setLink(result.url);
      void refresh();
    },
  });
  const revoke = useMutation({
    mutationFn: (kind: FeedKind) => calendarApi.revoke(organization.id, kind),
    onSuccess: refresh,
  });
  const showError = (err: unknown) => toast.error(messageOf(err));

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success('Link copied');
    } catch {
      toast.error('Could not copy. Select the link and copy it yourself.');
    }
  }

  const data = overview.data;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Calendar feeds</CardTitle>
        <CardDescription>
          See your dates in Google Calendar, Outlook or Apple Calendar. Feeds are read only, and a
          calendar app can take many hours to show a change.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {overview.isError && <Alert variant="error">{messageOf(overview.error)}</Alert>}
        {overview.isPending && <LoadingState />}

        {data && manages && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-divider pb-4">
            <p className="flex items-center gap-2 text-[13px] font-semibold">
              For this workspace
              <Badge tone={data.enabled ? 'success' : 'neutral'}>{data.enabled ? 'On' : 'Off'}</Badge>
            </p>
            <Button
              variant="secondary"
              disabled={save.isPending}
              onClick={() =>
                data.enabled
                  ? setConfirm({ action: 'off' })
                  : save.mutate(true, { onError: showError })
              }
            >
              {data.enabled ? 'Turn off feeds' : 'Turn on feeds'}
            </Button>
          </div>
        )}
        {data && !data.enabled && (
          <Alert variant="info">
            {manages
              ? 'Calendar feeds are off. No link works until you turn them on.'
              : 'Calendar feeds are off. Ask an owner or admin to turn them on.'}
          </Alert>
        )}

        {data && (
          <ul className="divide-y divide-border-strong">
            {FEEDS.filter((f) => f.kind !== 'team_time_off' || data.canSeeTeam).map((f) => {
              const feed = data.feeds.find((x) => x.kind === f.kind);
              return (
                <li key={f.kind} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="font-medium">{f.name}</p>
                    <p className="text-[12px] text-muted-foreground">
                      {f.summary}
                      {feed
                        ? feed.lastUsedAt
                          ? ` Last read ${formatDateTime(feed.lastUsedAt, organization.timezone)}.`
                          : ' Link made, not read yet.'
                        : ''}
                    </p>
                  </div>
                  {data.enabled && (
                    <Button
                      variant="secondary"
                      disabled={create.isPending}
                      onClick={() =>
                        feed
                          ? setConfirm({ action: 'replace', kind: f.kind })
                          : create.mutate(f.kind, { onError: showError })
                      }
                    >
                      {feed ? 'New link' : 'Get link'}
                    </Button>
                  )}
                  {feed && (
                    <Button
                      variant="secondary"
                      onClick={() => setConfirm({ action: 'revoke', kind: f.kind })}
                    >
                      Revoke
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>

      <Dialog open={Boolean(link)} onOpenChange={(open) => !open && setLink(undefined)}>
        <DialogContent onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>Copy your link now</DialogTitle>
            <DialogDescription>
              It is shown once. Anyone who has it can read this feed, so keep it private.
            </DialogDescription>
          </DialogHeader>
          <Input
            aria-label="Calendar link"
            readOnly
            value={link ?? ''}
            className="font-mono"
            onFocus={(e) => e.currentTarget.select()}
          />
          <ul className="mt-4 space-y-1 text-[13px]">
            <li>Google Calendar: Other calendars, then From URL.</li>
            <li>Outlook: Add calendar, then Subscribe from web.</li>
            <li>Apple Calendar: File, then New Calendar Subscription.</li>
          </ul>
          <DialogFooter>
            <Button variant="secondary" onClick={() => link && copy(link)}>
              Copy link
            </Button>
            <Button onClick={() => setLink(undefined)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmationDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={
          confirm?.action === 'off'
            ? 'Turn off calendar feeds?'
            : confirm?.action === 'replace'
              ? 'Make a new link?'
              : 'Revoke link?'
        }
        description={
          confirm?.action === 'off'
            ? 'Every link stops working until you turn feeds on again.'
            : 'The old link stops working at once. Calendars using it must be set up again.'
        }
        confirmLabel={
          confirm?.action === 'off'
            ? 'Turn off feeds'
            : confirm?.action === 'replace'
              ? 'Make new link'
              : 'Revoke'
        }
        onConfirm={async () => {
          if (confirm?.action === 'off') await save.mutateAsync(false);
          else if (confirm?.action === 'replace') await create.mutateAsync(confirm.kind);
          else if (confirm) await revoke.mutateAsync(confirm.kind);
        }}
      />
    </Card>
  );
}
