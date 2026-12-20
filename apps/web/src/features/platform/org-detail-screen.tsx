'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PLATFORM_REASON_MAX, type PlatformOrgDetailDto } from '@work/shared';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import * as React from 'react';
import { PageHeader } from '@/components/layout/page';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { formatDateTime } from '@/lib/format';
import { platformApi, platformKeys } from './api';
import { formatBytes, reasonProblem } from './format';
import { StatusBadge } from './orgs-screen';
import { QueryBoundary } from './platform-shell';
import { AuditTable } from './audit-screen';

function ReasonDialog({
  org,
  open,
  onOpenChange,
}: {
  org: PlatformOrgDetailDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const client = useQueryClient();
  const suspending = org.status === 'active';
  const [reason, setReason] = React.useState('');
  const [touched, setTouched] = React.useState(false);
  const problem = reasonProblem(reason);

  const run = useMutation({
    mutationFn: () =>
      suspending
        ? platformApi.suspend(org.id, reason.trim())
        : platformApi.reactivate(org.id, reason.trim()),
    onSuccess: (updated) => {
      client.setQueryData(platformKeys.org(org.id), updated);
      void client.invalidateQueries({ queryKey: ['platform', 'orgs'] });
      void client.invalidateQueries({ queryKey: ['platform', 'audit'] });
      setReason('');
      setTouched(false);
      onOpenChange(false);
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!run.isPending) {
          run.reset();
          onOpenChange(next);
        }
      }}
    >
      <DialogContent>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setTouched(true);
            if (!problem) run.mutate();
          }}
          className="space-y-4"
        >
          <DialogHeader>
            <DialogTitle>{suspending ? 'Suspend' : 'Reactivate'} {org.name}</DialogTitle>
            <DialogDescription>
              {suspending
                ? 'Members lose access and background jobs pause. Nothing is deleted, and the owner can still sign in and export their data.'
                : 'Members get their access back and paused jobs resume.'}{' '}
              The owner is told by email, and the reason is recorded in the organization&apos;s own
              audit log, so write it for them to read.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <label htmlFor="platform-reason" className="text-[13px] font-semibold">
              Reason (plain text)
            </label>
            <Textarea
              id="platform-reason"
              value={reason}
              maxLength={PLATFORM_REASON_MAX + 50}
              onChange={(e) => setReason(e.target.value)}
              onBlur={() => setTouched(true)}
              aria-invalid={touched && !!problem}
              aria-describedby="platform-reason-help"
              rows={4}
            />
            <p
              id="platform-reason-help"
              className={touched && problem ? 'text-[12px] text-danger' : 'text-[12px] text-muted-foreground'}
            >
              {touched && problem ? problem : `10 to ${PLATFORM_REASON_MAX} characters.`}{' '}
              {reason.trim().length}/{PLATFORM_REASON_MAX}
            </p>
          </div>
          {run.isError && (
            <Alert variant="error">
              {run.error instanceof Error ? run.error.message : 'Something went wrong.'}
            </Alert>
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={run.isPending}>
              Cancel
            </Button>
            <Button type="submit" variant={suspending ? 'destructive' : 'primary'} disabled={run.isPending}>
              {run.isPending ? 'Working' : suspending ? 'Suspend organization' : 'Reactivate organization'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function OrganizationDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const me = useQuery({ queryKey: platformKeys.me, queryFn: platformApi.me, staleTime: 60_000 });
  const query = useQuery({ queryKey: platformKeys.org(id), queryFn: () => platformApi.org(id) });
  const [open, setOpen] = React.useState(false);
  const org = query.data;

  return (
    <>
      <Link href="/platform" className="inline-flex items-center gap-1 text-[13px] text-link hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> All organizations
      </Link>
      <QueryBoundary query={query}>
        {org && (
          <>
            <PageHeader
              title={org.name}
              description={`${org.slug} · created ${formatDateTime(org.createdAt)}`}
              actions={
                <>
                  <StatusBadge status={org.status} />
                  {me.data?.canSuspend && (
                    <Button
                      variant={org.status === 'active' ? 'destructive' : 'secondary'}
                      onClick={() => setOpen(true)}
                    >
                      {org.status === 'active' ? 'Suspend…' : 'Reactivate…'}
                    </Button>
                  )}
                </>
              }
            />
            {org.status === 'suspended' && (
              <Alert variant="warning">
                <p className="font-semibold">Suspended {org.suspendedAt ? formatDateTime(org.suspendedAt) : ''}</p>
                {/* Plain text only: React escapes it, and nothing here renders HTML. */}
                <p className="whitespace-pre-wrap break-words">{org.suspendedReason}</p>
              </Alert>
            )}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ['Members', String(org.memberCount)],
                ['Projects', String(org.projectCount)],
                ['Issues', String(org.issueCount)],
                ['Storage used', formatBytes(org.storageBytes)],
              ].map(([label, value]) => (
                <Card key={label}>
                  <CardHeader>
                    <CardTitle className="text-[13px] text-muted-foreground">{label}</CardTitle>
                  </CardHeader>
                  <CardContent className="text-2xl font-bold tabular-nums">{value}</CardContent>
                </Card>
              ))}
            </div>
            <dl className="grid gap-2 text-[13px] sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Owner</dt>
                <dd>{org.owner ? `${org.owner.name} (${org.owner.email})` : 'none'}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Last activity</dt>
                <dd>{org.lastActivityAt ? formatDateTime(org.lastActivityAt) : 'none'}</dd>
              </div>
            </dl>
            <section aria-labelledby="platform-recent" className="space-y-2">
              <h2 id="platform-recent" className="text-lg font-semibold">
                Last {org.recentAudit.length} platform audit entries
              </h2>
              <AuditTable items={org.recentAudit} />
            </section>
            <ReasonDialog key={org.status} org={org} open={open} onOpenChange={setOpen} />
          </>
        )}
      </QueryBoundary>
    </>
  );
}
