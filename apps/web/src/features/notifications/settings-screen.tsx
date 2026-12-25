'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DIGEST_CHOICES,
  DIGEST_LABELS,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_CHANNEL_LABELS,
  NOTIFICATION_KINDS,
  NOTIFICATION_KIND_HINTS,
  NOTIFICATION_KIND_LABELS,
  type DigestChoice,
  type NotificationChannel,
  type NotificationKind,
  type NotificationPreferencesDto,
} from '@work/shared';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PageContainer, PageHeader, SectionHeader } from '@/components/layout/page';
import { LoadingState } from '@/components/layout/states';
import { Checkbox } from '@/components/ui/checkbox';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SelectField } from '@/components/ui/select';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { timezoneOptions } from '@/lib/format';
import { notificationsApi, preferencesKey } from './api';

type Draft = Pick<NotificationPreferencesDto, 'kinds' | 'quietHours' | 'digest'>;

const draftOf = (p: NotificationPreferencesDto): Draft => ({
  kinds: structuredClone(p.kinds),
  quietHours: { ...p.quietHours },
  digest: p.digest,
});

export function NotificationSettingsScreen() {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: preferencesKey(organization.id),
    queryFn: () => notificationsApi.preferences(organization.id),
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (query.data && draft === null) setDraft(draftOf(query.data));
  }, [query.data, draft]);

  const zones = useMemo(() => {
    const all = timezoneOptions();
    const current = draft?.quietHours.timezone;
    return (current && !all.includes(current) ? [current, ...all] : all).map((z) => ({
      value: z,
      label: z,
    }));
  }, [draft?.quietHours.timezone]);

  const save = useMutation({
    mutationFn: (d: Draft) =>
      notificationsApi.updatePreferences(organization.id, {
        kinds: d.kinds,
        quietHours: d.quietHours,
        digest: d.digest,
      }),
    onSuccess: (saved) => {
      queryClient.setQueryData(preferencesKey(organization.id), saved);
      setDraft(draftOf(saved));
      setError(null);
      toast.success('Notification settings saved');
    },
    onError: (e) =>
      setError(e instanceof ApiError ? e.message : 'Could not save. Try again.'),
  });

  if (query.isPending || (query.data && !draft)) {
    return (
      <PageContainer>
        <PageHeader title="Notifications" />
        <LoadingState label="Loading settings" />
      </PageContainer>
    );
  }
  if (query.isError || !draft) {
    return (
      <PageContainer>
        <PageHeader title="Notifications" />
        <Alert variant="error">
          Could not load your settings.{' '}
          <Button variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </Alert>
      </PageContainer>
    );
  }

  const toggle = (kind: NotificationKind, channel: NotificationChannel, value: boolean) =>
    setDraft({ ...draft, kinds: { ...draft.kinds, [kind]: { ...draft.kinds[kind], [channel]: value } } });
  const quiet = draft.quietHours;
  const setQuiet = (patch: Partial<Draft['quietHours']>) =>
    setDraft({ ...draft, quietHours: { ...quiet, ...patch } });

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader
        title="Notifications"
        description="Quiet by default. Choose what reaches you, and where."
      />
      {error && <Alert variant="error">{error}</Alert>}

      <section className="space-y-3">
        <SectionHeader title="What to send" />
        <Card className="overflow-hidden p-0">
          <Table className="w-full text-sm">
            <TableHeader>
              <TableRow className="border-b border-divider text-left text-[13px] text-muted-foreground">
                <TableHead scope="col" className="px-4 py-2 font-medium">
                  Kind
                </TableHead>
                {NOTIFICATION_CHANNELS.map((c) => (
                  <TableHead key={c} scope="col" className="w-24 px-4 py-2 font-medium">
                    {NOTIFICATION_CHANNEL_LABELS[c]}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-divider">
              {NOTIFICATION_KINDS.map((kind) => (
                <TableRow key={kind}>
                  <TableHead scope="row" className="px-4 py-3 text-left font-normal">
                    <span className="block font-medium">{NOTIFICATION_KIND_LABELS[kind]}</span>
                    <span className="block text-[13px] text-muted-foreground">
                      {NOTIFICATION_KIND_HINTS[kind]}
                    </span>
                  </TableHead>
                  {NOTIFICATION_CHANNELS.map((c) => (
                    <TableCell key={c} className="px-4 py-3">
                      <Checkbox
                        checked={draft.kinds[kind][c]}
                        onCheckedChange={(v) => toggle(kind, c, v === true)}
                        aria-label={`${NOTIFICATION_KIND_LABELS[kind]} by ${NOTIFICATION_CHANNEL_LABELS[c]}`}
                      />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </section>

      <section className="space-y-3">
        <SectionHeader
          title="Quiet hours"
          description="Emails wait until quiet hours end. The inbox still updates."
        />
        <Card className="space-y-4 p-4">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={quiet.enabled}
              onCheckedChange={(v) => setQuiet({ enabled: v === true })}
            />
            Pause emails during quiet hours
          </label>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="quiet-start">From</Label>
              <Input
                id="quiet-start"
                type="time"
                value={quiet.start}
                disabled={!quiet.enabled}
                onChange={(e) => setQuiet({ start: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="quiet-end">Until</Label>
              <Input
                id="quiet-end"
                type="time"
                value={quiet.end}
                disabled={!quiet.enabled}
                onChange={(e) => setQuiet({ end: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="quiet-zone">Time zone</Label>
              <SelectField
                id="quiet-zone"
                value={quiet.timezone}
                disabled={!quiet.enabled}
                options={zones}
                onValueChange={(v) => setQuiet({ timezone: v })}
              />
            </div>
          </div>
        </Card>
      </section>

      <section className="space-y-3">
        <SectionHeader
          title="Summary email"
          description="A digest replaces instant emails. Empty summaries are never sent."
        />
        <Card className="p-4">
          <div className="max-w-xs space-y-1.5">
            <Label htmlFor="digest">How often</Label>
            <SelectField
              id="digest"
              value={draft.digest}
              options={DIGEST_CHOICES.map((d) => ({ value: d, label: DIGEST_LABELS[d] }))}
              onValueChange={(v) => setDraft({ ...draft, digest: v as DigestChoice })}
            />
          </div>
        </Card>
      </section>

      <div className="flex gap-3">
        <Button loading={save.isPending} onClick={() => save.mutate(draft)}>
          Save settings
        </Button>
        <Button
          variant="secondary"
          disabled={save.isPending}
          onClick={() => query.data && setDraft(draftOf(query.data))}
        >
          Reset
        </Button>
      </div>
    </PageContainer>
  );
}
