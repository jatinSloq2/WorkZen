'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { formatHours, formatMinutes, nextWeek, previousWeek, type TimesheetDto } from '@work/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { SelectField } from '@/components/ui/select';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateOnly } from '@/lib/format';
import { accountabilityKey, timesheetsApi } from './api';

const weekday = (date: string) =>
  new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
const dayOfMonth = (date: string) =>
  new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );

export function TimesheetScreen() {
  const { organization } = useOrg();
  const [week, setWeek] = useState<string | undefined>();
  const [memberId, setMemberId] = useState<string | undefined>();
  const q = useQuery({
    queryKey: [...accountabilityKey(organization.id), 'timesheet', week ?? 'this', memberId ?? 'me'],
    queryFn: () => timesheetsApi.get(organization.id, { week, memberId }),
    placeholderData: keepPreviousData,
  });

  const sheet = q.data;
  return (
    <PageContainer>
      <PageHeader
        title="Timesheet"
        description="Hours per day and per issue for one person and one week, in the workspace time zone. It is for accuracy, not for comparing people."
      />
      {q.isPending ? (
        <LoadingState label="Loading timesheet" />
      ) : q.isError ? (
        <EmptyState
          title="We couldn’t load the timesheet"
          action={<Button onClick={() => q.refetch()}>Try again</Button>}
        />
      ) : (
        <Sheet
          sheet={sheet!}
          onWeek={(d) => setWeek(d)}
          onMember={(id) => setMemberId(id)}
          slug={organization.slug}
        />
      )}
    </PageContainer>
  );
}

function Sheet({
  sheet,
  onWeek,
  onMember,
  slug,
}: {
  sheet: TimesheetDto;
  onWeek: (date: string) => void;
  onMember: (id: string) => void;
  slug: string;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex items-center gap-1" role="group" aria-label="Week">
          <Button variant="secondary" size="icon-sm" aria-label="Previous week" onClick={() => onWeek(previousWeek(sheet.from).from)}>
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <span className="min-w-44 text-center text-[13px] font-semibold tabular-nums">
            {formatDateOnly(sheet.from)} – {formatDateOnly(sheet.to)}
          </span>
          <Button variant="secondary" size="icon-sm" aria-label="Next week" onClick={() => onWeek(nextWeek(sheet.from).from)}>
            <ChevronRight className="size-4" aria-hidden />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => onWeek(sheet.today)}>
            This week
          </Button>
        </div>
        {sheet.people.length > 1 && (
          <div className="space-y-1.5">
            <Label htmlFor="ts-person">Person</Label>
            <SelectField
              id="ts-person"
              value={sheet.member.id}
              onValueChange={onMember}
              options={sheet.people.map((p) => ({ value: p.id, label: p.name }))}
              className="w-56"
            />
          </div>
        )}
      </div>

      <p className="text-[13px] text-muted-foreground">
        {sheet.isSelf ? 'Your time' : `Time of ${sheet.member.name}`} · {sheet.timezone}
      </p>

      {sheet.partialView && (
        <Alert variant="info">
          This view leaves out time on issues you cannot open, so the totals may be lower than the
          person’s real total.
        </Alert>
      )}

      {sheet.needsReview.length > 0 && (
        <Alert variant="warning">
          <div className="space-y-1">
            <p className="font-semibold">
              {sheet.needsReview.length === 1 ? '1 entry was' : `${sheet.needsReview.length} entries were`}{' '}
              stopped automatically
            </p>
            <ul className="list-disc pl-4">
              {sheet.needsReview.map((f) => (
                <li key={f.id}>
                  {f.issueKey ?? 'An issue you cannot open'} · {formatDateOnly(f.workDate)} ·{' '}
                  {formatMinutes(f.minutes)}
                </li>
              ))}
            </ul>
            {sheet.isSelf && (
              <p>Open the issue and fix the time, or keep it as it is.</p>
            )}
          </div>
        </Alert>
      )}

      {sheet.rows.length === 0 ? (
        <Card>
          <EmptyState title="No time logged this week" description="Time logged on issues or with the timer shows up here." />
        </Card>
      ) : (
        <Card className="overflow-hidden p-0">
          <Table className="w-full min-w-[40rem] text-[13px]">
            <TableCaption className="sr-only">Hours per issue and day</TableCaption>
            <TableHeader>
              <TableRow className="border-b border-border text-left">
                <TableHead scope="col" className="px-3 py-2 font-semibold">Issue</TableHead>
                {sheet.days.map((d) => (
                  <TableHead key={d} scope="col" className="px-2 py-2 text-right font-semibold">
                    <span className="block">{weekday(d)}</span>
                    <span className="block text-xs font-normal text-muted-foreground">{dayOfMonth(d)}</span>
                  </TableHead>
                ))}
                <TableHead scope="col" className="px-3 py-2 text-right font-semibold">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-divider">
              {sheet.rows.map((r, i) => (
                <TableRow key={r.issue?.id ?? `hidden-${i}`}>
                  <TableHead scope="row" className="px-3 py-2 text-left font-normal">
                    {r.issue ? (
                      <Link
                        href={workspacePath(slug, `/issues/${r.issue.key}`)}
                        className="underline-offset-2 hover:underline"
                      >
                        <span className="font-mono font-semibold">{r.issue.key}</span>{' '}
                        <span className="text-muted-foreground">{r.issue.title}</span>
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">Issues you cannot open</span>
                    )}
                  </TableHead>
                  {r.minutesByDay.map((m, idx) => (
                    <TableCell key={idx} className="px-2 py-2 text-right tabular-nums">
                      {m > 0 ? formatMinutes(m) : <span className="text-subtle">–</span>}
                    </TableCell>
                  ))}
                  <TableCell className="px-3 py-2 text-right font-semibold tabular-nums">{formatMinutes(r.totalMinutes)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <tfoot>
              <TableRow className="border-t border-border-strong">
                <TableHead scope="row" className="px-3 py-2 text-left font-semibold">Total</TableHead>
                {sheet.dayTotals.map((m, idx) => (
                  <TableCell key={idx} className="px-2 py-2 text-right font-semibold tabular-nums">
                    {m > 0 ? formatMinutes(m) : '–'}
                  </TableCell>
                ))}
                <TableCell className="px-3 py-2 text-right font-bold tabular-nums">
                  {formatMinutes(sheet.totalMinutes)}
                  <Badge className="ml-2">{formatHours(sheet.totalMinutes)} h</Badge>
                </TableCell>
              </TableRow>
            </tfoot>
          </Table>
        </Card>
      )}
    </div>
  );
}
