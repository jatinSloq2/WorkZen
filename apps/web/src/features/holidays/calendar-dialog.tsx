'use client';

import { useQuery } from '@tanstack/react-query';
import { createHolidayCalendarSchema, type HolidayCalendarDto } from '@work/shared';
import { useState } from 'react';
import { toast } from 'sonner';
import { TextField } from '@/components/text-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { SelectField } from '@/components/ui/select';
import { useOrg } from '@/features/organizations/org-context';
import { teamsApi } from '@/features/teams/api';
import { ApiError } from '@/lib/api-client';
import { holidaysApi } from './api';

const WORKSPACE = 'workspace';

/** Creates the workspace calendar or a team calendar. Each exists at most once. */
export function CalendarDialog({
  open,
  onOpenChange,
  existing,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existing: HolidayCalendarDto[];
  onCreated: (calendar: HolidayCalendarDto) => void;
}) {
  const { organization } = useOrg();
  const teams = useQuery({
    queryKey: ['teams', organization.id, 'for-holiday-calendar'],
    queryFn: () => teamsApi.list(organization.id, { pageSize: 100, sort: 'name' }),
    enabled: open,
  });
  const hasWorkspace = existing.some((c) => !c.team);
  const taken = new Set(existing.flatMap((c) => (c.team ? [c.team.id] : [])));
  const options = [
    ...(hasWorkspace ? [] : [{ value: WORKSPACE, label: 'Whole workspace' }]),
    ...(teams.data?.items ?? [])
      .filter((t) => !taken.has(t.id))
      .map((t) => ({ value: t.id, label: `Team: ${t.name}` })),
  ];
  const [scope, setScope] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const chosen = scope || options[0]?.value || '';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    const label = options.find((o) => o.value === chosen)?.label ?? '';
    const parsed = createHolidayCalendarSchema.safeParse({
      name:
        name.trim() ||
        (chosen === WORKSPACE ? 'Company holidays' : `${label.replace('Team: ', '')} holidays`),
      teamId: chosen === WORKSPACE ? null : chosen,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    setPending(true);
    try {
      const calendar = await holidaysApi.createCalendar(organization.id, parsed.data);
      toast.success('Calendar created');
      onCreated(calendar);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>New holiday calendar</DialogTitle>
          <DialogDescription>
            A person&rsquo;s holidays are the workspace calendar plus the calendars of their teams.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error && <Alert variant="error">{error}</Alert>}
          {options.length === 0 && !teams.isPending ? (
            <Alert variant="info">Every team and the workspace already have a calendar.</Alert>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="calendar-scope">Applies to</Label>
                <SelectField
                  id="calendar-scope"
                  value={chosen}
                  onValueChange={setScope}
                  options={options}
                  placeholder={teams.isPending ? 'Loading teams…' : 'Choose'}
                />
              </div>
              <TextField
                label="Name (optional)"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || options.length === 0}>
              {pending ? 'Creating…' : 'Create calendar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
