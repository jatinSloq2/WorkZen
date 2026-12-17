'use client';

import { updateHolidayCalendarSchema, type HolidayCalendarDto } from '@work/shared';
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
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { holidaysApi } from './api';

/** Renames a holiday calendar. Which holidays it holds, and who they apply to, do not change. */
export function RenameCalendarDialog({
  calendar,
  onClose,
  onSaved,
}: {
  calendar: HolidayCalendarDto;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { organization } = useOrg();
  const [name, setName] = useState(calendar.name);
  const [error, setError] = useState<string>();
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    setFormError(undefined);
    const parsed = updateHolidayCalendarSchema.safeParse({ name });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    setPending(true);
    try {
      await holidaysApi.renameCalendar(organization.id, calendar.id, parsed.data);
      toast.success('Calendar renamed');
      onSaved();
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors?.name) setError(err.fieldErrors.name[0]);
      else setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Rename calendar</DialogTitle>
          <DialogDescription>
            {calendar.team
              ? `This calendar applies to ${calendar.team.name}.`
              : 'This calendar applies to the whole workspace.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
          <TextField
            label="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={error}
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || name.trim() === calendar.name}>
              {pending ? 'Saving…' : 'Save name'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
