'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PageHeader } from '@/components/layout/page';
import { platformApi, platformKeys } from './api';
import { formatBytes } from './format';
import { QueryBoundary } from './platform-shell';

function Bars({ label, rows }: { label: string; rows: { key: string; count: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <section aria-label={label} className="space-y-2">
      <h2 className="text-lg font-semibold">{label}</h2>
      <div
        role="img"
        aria-label={`${label}: ${rows.reduce((sum, r) => sum + r.count, 0)} in total`}
        className="flex h-32 items-end gap-px rounded-card border border-border bg-surface p-2"
      >
        {rows.map((r) => (
          <div
            key={r.key}
            title={`${r.key}: ${r.count}`}
            className="min-w-px flex-1 rounded-t-sm bg-primary"
            style={{ height: `${Math.max(2, (r.count / max) * 100)}%` }}
          />
        ))}
      </div>
      <Collapsible className="text-[13px]">
      <CollapsibleTrigger className="group flex items-center gap-1 text-link">
        <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" aria-hidden />
        Show the numbers
      </CollapsibleTrigger>
      <CollapsibleContent>
        <Table className="mt-2 w-full min-w-0 max-w-sm text-left">
          <TableCaption className="sr-only">{label}</TableCaption>
          <TableHeader className="text-muted-foreground">
            <TableRow>
              <TableHead scope="col" className="px-0 py-1">Period</TableHead>
              <TableHead scope="col" className="px-0 py-1 text-right">Sign-ups</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...rows].reverse().map((r) => (
              <TableRow key={r.key}>
                <TableCell className="px-0 py-0.5">{r.key}</TableCell>
                <TableCell className="px-0 py-0.5 text-right tabular-nums">{r.count}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CollapsibleContent>
      </Collapsible>
    </section>
  );
}

export function UsageScreen() {
  const query = useQuery({ queryKey: platformKeys.usage, queryFn: platformApi.usage });
  const u = query.data;
  return (
    <>
      <PageHeader title="Usage" description="Totals only. There are no per-person rows or rankings." />
      <QueryBoundary query={query}>
        {u && (
          <>
            <dl className="grid gap-3 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
              {[
                ['Active organizations, 7 days', u.activeOrganizations.last7Days],
                ['Active organizations, 30 days', u.activeOrganizations.last30Days],
                ['Organizations', u.totals.organizations],
                ['Users', u.totals.users],
                ['Projects', u.totals.projects],
                ['Issues', u.totals.issues],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-card border border-border bg-surface p-3">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="text-xl font-bold tabular-nums">{value}</dd>
                </div>
              ))}
              <div className="rounded-card border border-border bg-surface p-3">
                <dt className="text-muted-foreground">Storage</dt>
                <dd className="text-xl font-bold tabular-nums">{formatBytes(u.totals.storageBytes)}</dd>
              </div>
            </dl>
            <Bars label="Sign-ups per day (90 days)" rows={u.signupsPerDay.map((d) => ({ key: d.date, count: d.count }))} />
            <Bars label="Sign-ups per week" rows={u.signupsPerWeek.map((d) => ({ key: d.weekStart, count: d.count }))} />
            <p className="text-[12px] text-muted-foreground">
              Active means a member had a session, or the organization&apos;s audit log has an entry, in
              the period.
            </p>
          </>
        )}
      </QueryBoundary>
    </>
  );
}
