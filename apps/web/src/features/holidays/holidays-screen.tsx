'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { todayIn, type HolidayCalendarDto, type HolidayDto } from '@work/shared';
import { CalendarDays, Plus, Upload } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTable, type Column } from '@/components/ui/data-table';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { SelectField } from '@/components/ui/select';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateOnly } from '@/lib/format';
import { holidaysApi, holidaysKey } from './api';
import { CalendarDialog } from './calendar-dialog';
import { HolidayFormDialog } from './holiday-form-dialog';
import { ImportHolidaysDialog } from './import-holidays-dialog';
import { RenameCalendarDialog } from './rename-calendar-dialog';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekdayOf = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];

/** Everyone sees the calendars, because everyone's hours depend on them. Owners and admins edit. */
export function HolidaysScreen() {
  const { organization, can } = useOrg();
  const canManage = can('holidays.manage');
  const queryClient = useQueryClient();
  const thisYear = Number(todayIn(organization.timezone).slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [calendarId, setCalendarId] = useState<string>();
  const [newCalendar, setNewCalendar] = useState(false);
  const [editing, setEditing] = useState<HolidayDto | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const [removing, setRemoving] = useState<HolidayDto | null>(null);
  const [removingCalendar, setRemovingCalendar] = useState(false);
  const [renamingCalendar, setRenamingCalendar] = useState(false);

  const calendars = useQuery({
    queryKey: [...holidaysKey(organization.id), 'calendars'],
    queryFn: () => holidaysApi.calendars(organization.id),
  });
  const list = calendars.data ?? [];
  const current: HolidayCalendarDto | undefined = list.find((c) => c.id === calendarId) ?? list[0];

  const holidays = useQuery({
    queryKey: [...holidaysKey(organization.id), 'list', current?.id, year],
    queryFn: () => holidaysApi.list(organization.id, current!.id, year),
    enabled: Boolean(current),
  });
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: holidaysKey(organization.id) });

  const columns: Column<HolidayDto>[] = [
    {
      key: 'date',
      header: 'Date',
      cell: (h) => <span className="tabular-nums">{formatDateOnly(h.date)}</span>,
    },
    { key: 'day', header: 'Day', hideBelow: 'sm', cell: (h) => weekdayOf(h.date) },
    {
      key: 'name',
      header: 'Holiday',
      cell: (h) => <span className="font-semibold">{h.name}</span>,
    },
    {
      key: 'half',
      header: 'Length',
      hideBelow: 'md',
      cell: (h) => (h.halfDay ? <Badge tone="warning">Half day</Badge> : 'Full day'),
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: '',
            cell: (h: HolidayDto) => (
              <span className="flex justify-end gap-1">
                <Button variant="ghost" size="sm" onClick={() => setEditing(h)}>
                  Edit<span className="sr-only"> {h.name}</span>
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setRemoving(h)}>
                  Remove<span className="sr-only"> {h.name}</span>
                </Button>
              </span>
            ),
          } satisfies Column<HolidayDto>,
        ]
      : []),
  ];

  const years = [thisYear - 1, thisYear, thisYear + 1, thisYear + 2];
  if (!years.includes(year)) years.push(year);

  return (
    <PageContainer>
      <PageHeader
        title="Holidays"
        description="Days off for everyone, subtracted from available hours in Workload."
        actions={
          canManage && (
            <Button onClick={() => setNewCalendar(true)} variant="secondary">
              <Plus className="size-4" aria-hidden /> New calendar
            </Button>
          )
        }
      />

      {calendars.isError && (
        <Alert variant="error">
          Could not load the holiday calendars.{' '}
          <Button variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline" onClick={() => void calendars.refetch()}>
            Try again
          </Button>
        </Alert>
      )}

      {calendars.isPending && (
        <Card className="h-40 animate-pulse" aria-busy aria-label="Loading" />
      )}

      {!calendars.isPending && !calendars.isError && !current && (
        <Card>
          <EmptyState
            icon={CalendarDays}
            title="No holiday calendar yet"
            description={
              canManage
                ? 'Create the workspace calendar, then add or import its holidays.'
                : 'An admin has not set up holidays yet. Until then, nobody’s hours are reduced.'
            }
            action={
              canManage && <Button onClick={() => setNewCalendar(true)}>Create calendar</Button>
            }
          />
        </Card>
      )}

      {current && (
        <>
          <div className="mb-4 flex flex-wrap items-end gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="holiday-calendar">Calendar</Label>
              <SelectField
                id="holiday-calendar"
                className="w-64"
                value={current.id}
                onValueChange={setCalendarId}
                options={list.map((c) => ({
                  value: c.id,
                  label: c.team ? `${c.name} (${c.team.name})` : c.name,
                }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="holiday-year">Year</Label>
              <SelectField
                id="holiday-year"
                className="w-32"
                value={String(year)}
                onValueChange={(v) => setYear(Number(v))}
                options={years.sort().map((y) => ({ value: String(y), label: String(y) }))}
              />
            </div>
            {canManage && (
              <div className="ml-auto flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => setImporting(true)}>
                  <Upload className="size-4" aria-hidden /> Import
                </Button>
                <Button onClick={() => setEditing('new')}>
                  <Plus className="size-4" aria-hidden /> Add holiday
                </Button>
              </div>
            )}
          </div>

          {holidays.isError ? (
            <Alert variant="error">
              Could not load the holidays.{' '}
              <Button variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline" onClick={() => void holidays.refetch()}>
                Try again
              </Button>
            </Alert>
          ) : (
            <Card>
              <DataTable
                caption={`${current.name}, ${year}`}
                columns={columns}
                rows={holidays.data?.holidays ?? []}
                getRowId={(h) => h.id}
                loading={holidays.isPending}
                empty={
                  <EmptyState
                    icon={CalendarDays}
                    title={`No holidays in ${year}`}
                    description={
                      canManage ? 'Add one, or import a whole list at once.' : 'Nothing to show.'
                    }
                    action={
                      canManage && <Button onClick={() => setEditing('new')}>Add holiday</Button>
                    }
                  />
                }
              />
            </Card>
          )}

          <p className="mt-3 text-[13px] text-muted-foreground">
            {current.team
              ? `Applies to members of ${current.team.name}, on top of the workspace calendar.`
              : 'Applies to everyone in the workspace.'}
            {canManage && (
              <>
                {' '}
                <Button
                  variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline"
                  onClick={() => setRenamingCalendar(true)}
                >
                  Rename this calendar
                </Button>
                {' · '}
                <Button
                  variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline"
                  onClick={() => setRemovingCalendar(true)}
                >
                  Delete this calendar
                </Button>
              </>
            )}
          </p>
        </>
      )}

      {current && editing && (
        <HolidayFormDialog
          key={editing === 'new' ? 'new' : editing.id}
          open
          onOpenChange={(o) => !o && setEditing(null)}
          calendarId={current.id}
          holiday={editing === 'new' ? undefined : editing}
          defaultDate={`${year}-01-01`}
          onSaved={refresh}
        />
      )}
      {current && importing && (
        <ImportHolidaysDialog
          open
          onOpenChange={(o) => !o && setImporting(false)}
          calendarId={current.id}
          onSaved={refresh}
        />
      )}
      {current && renamingCalendar && (
        <RenameCalendarDialog
          calendar={current}
          onClose={() => setRenamingCalendar(false)}
          onSaved={refresh}
        />
      )}
      {newCalendar && (
        <CalendarDialog
          open
          onOpenChange={(o) => !o && setNewCalendar(false)}
          existing={list}
          onCreated={(c) => {
            setCalendarId(c.id);
            refresh();
          }}
        />
      )}
      <ConfirmationDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Remove this holiday?"
        description={
          removing
            ? `${removing.name} on ${formatDateOnly(removing.date)} stops reducing available hours.`
            : ''
        }
        confirmLabel="Remove holiday"
        onConfirm={async () => {
          await holidaysApi.remove(organization.id, removing!.id);
          toast.success('Holiday removed');
          refresh();
        }}
      />
      <ConfirmationDialog
        open={removingCalendar}
        onOpenChange={setRemovingCalendar}
        title="Delete this calendar?"
        description={
          current
            ? `${current.name} and its ${current.holidayCount} holiday(s) are deleted. Available hours go up on those days.`
            : ''
        }
        confirmLabel="Delete calendar"
        onConfirm={async () => {
          await holidaysApi.removeCalendar(organization.id, current!.id);
          toast.success('Calendar deleted');
          setCalendarId(undefined);
          refresh();
        }}
      />
    </PageContainer>
  );
}
