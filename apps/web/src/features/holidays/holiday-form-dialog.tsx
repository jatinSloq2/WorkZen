'use client';

import { holidaySchema, type HolidayDto } from '@work/shared';
import { useState } from 'react';
import { toast } from 'sonner';
import { TextField } from '@/components/text-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { holidaysApi } from './api';

/** Adds a holiday to a calendar, or edits one. */
export function HolidayFormDialog({
  open,
  onOpenChange,
  calendarId,
  holiday,
  defaultDate,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  calendarId: string;
  holiday?: HolidayDto;
  defaultDate?: string;
  onSaved: () => void;
}) {
  const { organization } = useOrg();
  const [date, setDate] = useState(holiday?.date ?? defaultDate ?? '');
  const [name, setName] = useState(holiday?.name ?? '');
  const [halfDay, setHalfDay] = useState(holiday?.halfDay ?? false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(undefined);
    const parsed = holidaySchema.safeParse({ date, name, halfDay });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0] ?? 'form')] ??= i.message;
      setErrors(next);
      return;
    }
    setPending(true);
    try {
      if (holiday) await holidaysApi.update(organization.id, holiday.id, parsed.data);
      else await holidaysApi.create(organization.id, calendarId, parsed.data);
      toast.success(holiday ? 'Holiday saved' : 'Holiday added');
      onSaved();
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        const next: Record<string, string> = {};
        for (const [k, v] of Object.entries(err.fieldErrors)) next[k] = v[0] ?? '';
        setErrors(next);
      } else {
        setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{holiday ? 'Edit holiday' : 'Add a holiday'}</DialogTitle>
          <DialogDescription>
            Holidays reduce everyone&rsquo;s available hours on that day.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
          <div className="space-y-1.5">
            <Label htmlFor="holiday-date">Date</Label>
            <DatePicker
              id="holiday-date"
              value={date}
              onChange={setDate}
              invalid={Boolean(errors.date)}
              aria-describedby={errors.date ? 'holiday-date-error' : undefined}
            />
            {errors.date && (
              <p id="holiday-date-error" className="text-[13px] text-danger">
                {errors.date}
              </p>
            )}
          </div>
          <TextField
            label="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
          />
          <label className="flex items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              className="size-4 rounded border-border"
              checked={halfDay}
              onChange={(e) => setHalfDay(e.target.checked)}
            />
            Half day (takes off half of that day&rsquo;s hours)
          </label>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Saving…' : holiday ? 'Save holiday' : 'Add holiday'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
