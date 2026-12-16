'use client';

import {
  requestTimeOffSchema,
  TIME_OFF_TYPES,
  TIME_OFF_TYPE_LABELS,
  type TimeOffType,
} from '@work/shared';
import { useState } from 'react';
import { toast } from 'sonner';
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
import { SelectField } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { timeOffApi } from './api';

export function RequestTimeOffDialog({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const { organization } = useOrg();
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [halfDay, setHalfDay] = useState(false);
  const [type, setType] = useState<TimeOffType>('vacation');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(undefined);
    // A half day is one day, so the end date follows the start date.
    const parsed = requestTimeOffSchema.safeParse({
      startDate,
      endDate: halfDay ? startDate : endDate,
      halfDay,
      type,
      reason,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0] ?? 'form')] ??= i.message;
      setErrors(next);
      return;
    }
    setPending(true);
    try {
      await timeOffApi.request(organization.id, parsed.data);
      toast.success('Time off requested');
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
          <DialogTitle>Request time off</DialogTitle>
          <DialogDescription>
            Your manager or team lead approves it. Approved time off lowers your available hours in
            Workload. There are no balances to track.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="timeoff-start">{halfDay ? 'Day' : 'From'}</Label>
              <DatePicker
                id="timeoff-start"
                value={startDate}
                onChange={setStartDate}
                invalid={Boolean(errors.startDate)}
              />
              {errors.startDate && <p className="text-[13px] text-danger">{errors.startDate}</p>}
            </div>
            {!halfDay && (
              <div className="space-y-1.5">
                <Label htmlFor="timeoff-end">To</Label>
                <DatePicker
                  id="timeoff-end"
                  value={endDate}
                  onChange={setEndDate}
                  invalid={Boolean(errors.endDate)}
                />
                {errors.endDate && <p className="text-[13px] text-danger">{errors.endDate}</p>}
              </div>
            )}
          </div>
          <label className="flex items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              className="size-4 rounded border-border"
              checked={halfDay}
              onChange={(e) => setHalfDay(e.target.checked)}
            />
            Half day
          </label>
          {errors.halfDay && <p className="text-[13px] text-danger">{errors.halfDay}</p>}
          <div className="space-y-1.5">
            <Label htmlFor="timeoff-type">Type</Label>
            <SelectField
              id="timeoff-type"
              value={type}
              onValueChange={(v) => setType(v as TimeOffType)}
              options={TIME_OFF_TYPES.map((t) => ({ value: t, label: TIME_OFF_TYPE_LABELS[t] }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="timeoff-reason">Reason (optional)</Label>
            <Textarea
              id="timeoff-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-invalid={errors.reason ? true : undefined}
            />
            {errors.reason && <p className="text-[13px] text-danger">{errors.reason}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Sending…' : 'Send request'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
