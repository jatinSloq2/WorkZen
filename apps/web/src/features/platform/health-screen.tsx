'use client';

import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { PageHeader } from '@/components/layout/page';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatDateTime } from '@/lib/format';
import { platformApi, platformKeys } from './api';
import { formatAge } from './format';
import { QueryBoundary } from './platform-shell';

export function HealthScreen() {
  const query = useQuery({
    queryKey: platformKeys.health,
    queryFn: platformApi.health,
    refetchInterval: 30_000,
  });
  const h = query.data;
  return (
    <>
      <PageHeader
        title="Service health"
        description="Read only. There are no retry or delete buttons here."
        actions={
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()} disabled={query.isFetching}>
            <RefreshCw className="size-4" aria-hidden /> Refresh
          </Button>
        }
      />
      <QueryBoundary query={query}>
        {h && (
          <>
            <div className="flex flex-wrap gap-3 text-[13px]">
              <Badge tone={h.database.ok ? 'success' : 'danger'}>Database {h.database.ok ? 'ok' : 'down'}</Badge>
              <Badge tone={h.redis.ok ? 'success' : 'danger'}>Redis {h.redis.ok ? 'ok' : 'down'}</Badge>
              <span className="text-muted-foreground">Checked {formatDateTime(h.checkedAt)}</span>
            </div>
            <Alert variant="info">
              <p>
                There is no worker heartbeat. Newest completed job:{' '}
                {h.worker.lastCompletedAt
                  ? `${formatDateTime(h.worker.lastCompletedAt)} (${formatAge(h.worker.lastCompletedAgeSeconds)} ago)`
                  : 'none recorded'}
                .
              </p>
            </Alert>
            <dl className="grid gap-3 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-card border border-border bg-surface p-3">
                <dt className="text-muted-foreground">Outbox pending</dt>
                <dd className="text-xl font-bold tabular-nums">{h.outbox.pending}</dd>
              </div>
              <div className="rounded-card border border-border bg-surface p-3">
                <dt className="text-muted-foreground">Outbox pending over 5 minutes</dt>
                <dd className="text-xl font-bold tabular-nums">{h.outbox.pendingOlderThanFiveMinutes}</dd>
              </div>
              <div className="rounded-card border border-border bg-surface p-3">
                <dt className="text-muted-foreground">Email deliveries pending</dt>
                <dd className="text-xl font-bold tabular-nums">{h.emailDeliveries.pending}</dd>
              </div>
              <div className="rounded-card border border-border bg-surface p-3">
                <dt className="text-muted-foreground">Email deliveries failed</dt>
                <dd className="text-xl font-bold tabular-nums">{h.emailDeliveries.failed}</dd>
              </div>
            </dl>
            <div className="overflow-x-auto rounded-card border border-border bg-surface">
              <table className="w-full text-left text-[13px]">
                <caption className="sr-only">Queues</caption>
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-2">Queue</th>
                    <th scope="col" className="px-4 py-2 text-right">Waiting</th>
                    <th scope="col" className="px-4 py-2 text-right">Active</th>
                    <th scope="col" className="px-4 py-2 text-right">Delayed</th>
                    <th scope="col" className="px-4 py-2 text-right">Failed</th>
                  </tr>
                </thead>
                <tbody>
                  {h.queues.map((q) => (
                    <tr key={q.name} className="border-b border-divider last:border-0">
                      <th scope="row" className="px-4 py-2 font-mono text-[12px] font-normal">{q.name}</th>
                      <td className="px-4 py-2 text-right tabular-nums">{q.counts.waiting}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{q.counts.active}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{q.counts.delayed}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{q.counts.failed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <section aria-labelledby="platform-failed" className="space-y-2">
              <h2 id="platform-failed" className="text-lg font-semibold">Latest failed jobs</h2>
              {h.queues.every((q) => q.failed.length === 0) ? (
                <p className="text-[13px] text-muted-foreground">No failed jobs.</p>
              ) : (
                h.queues
                  .filter((q) => q.failed.length > 0)
                  .map((q) => (
                    <div key={q.name} className="overflow-x-auto rounded-card border border-border bg-surface">
                      <table className="w-full text-left text-[13px]">
                        <caption className="px-4 py-2 text-left font-mono text-[12px]">{q.name}</caption>
                        <thead className="border-b border-border text-muted-foreground">
                          <tr>
                            <th scope="col" className="px-4 py-2">Job</th>
                            <th scope="col" className="px-4 py-2">When</th>
                            <th scope="col" className="px-4 py-2 text-right">Attempts</th>
                            <th scope="col" className="px-4 py-2">Error</th>
                          </tr>
                        </thead>
                        <tbody>
                          {q.failed.map((job, i) => (
                            <tr key={`${q.name}-${i}`} className="border-b border-divider align-top last:border-0">
                              <td className="px-4 py-2 font-mono text-[12px]">{job.name}</td>
                              <td className="whitespace-nowrap px-4 py-2">{job.at ? formatDateTime(job.at) : 'unknown'}</td>
                              <td className="px-4 py-2 text-right tabular-nums">{job.attempts}</td>
                              <td className="max-w-lg whitespace-pre-wrap break-words px-4 py-2">{job.error}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))
              )}
            </section>
          </>
        )}
      </QueryBoundary>
    </>
  );
}
