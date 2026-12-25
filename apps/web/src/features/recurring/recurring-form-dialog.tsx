'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  MAX_RECURRING_NAME,
  RECURRING_KINDS,
  RECURRING_KIND_LABELS,
  WEEKDAY_NAMES,
  createRecurringRuleSchema,
  scheduleProblems,
  todayIn,
  upcomingPeriods,
  updateRecurringRuleSchema,
  type RecurringKind,
  type RecurringRuleDto,
  type RecurringSchedule,
} from '@work/shared';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { DatePicker } from '@/components/ui/date-picker';
import { TextField } from '@/components/text-field';
import { Checkbox } from '@/components/ui/checkbox';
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
import { PersonField } from '@/features/projects/person-field';
import { useTemplates } from '@/features/templates/hooks';
import { ApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';
import { recurringApi } from './api';
import { recurringKey } from './hooks';

type Person = { id: string; name: string } | null;

/** Create (with `projectId`) or edit (with `rule`) a recurring task. */
export function RecurringFormDialog({
  open,
  onOpenChange,
  projectId,
  rule,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  rule?: RecurringRuleDto;
}) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const templates = useTemplates(organization.id, projectId);
  const zone = organization.timezone;

  const [name, setName] = useState(rule?.name ?? '');
  const [templateId, setTemplateId] = useState(rule?.template?.id ?? '');
  const [kind, setKind] = useState<RecurringKind>(rule?.schedule.kind ?? 'weekly');
  const [weekdays, setWeekdays] = useState<number[]>(rule?.schedule.weekdays ?? [1]);
  const [dayOfMonth, setDayOfMonth] = useState(String(rule?.schedule.dayOfMonth ?? 1));
  const [intervalDays, setIntervalDays] = useState(String(rule?.schedule.intervalDays ?? 7));
  const [timeOfDay, setTimeOfDay] = useState(rule?.schedule.timeOfDay ?? '09:00');
  const [startDate, setStartDate] = useState(rule?.schedule.startDate ?? todayIn(zone));
  const [endDate, setEndDate] = useState(rule?.schedule.endDate ?? '');
  const [assignee, setAssignee] = useState<Person>(rule?.assignee ?? null);
  const [reviewer, setReviewer] = useState<Person>(rule?.reviewer ?? null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const schedule: RecurringSchedule = {
    kind,
    weekdays: kind === 'weekly' ? weekdays : [],
    dayOfMonth: kind === 'monthly_day' ? Number(dayOfMonth) || null : null,
    intervalDays: kind === 'every_n_days' ? Number(intervalDays) || null : null,
    timeOfDay,
    timeZone: zone,
    startDate,
    endDate: endDate === '' ? null : endDate,
  };

  // The live preview uses the same shared module as the server, so what you see is what runs.
  const preview = useMemo(() => {
    if (Object.keys(scheduleProblems(schedule)).length > 0) return null;
    return upcomingPeriods(schedule, new Date(), 5);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, weekdays, dayOfMonth, intervalDays, timeOfDay, startDate, endDate, zone]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const body = {
      name,
      templateId,
      kind,
      weekdays,
      dayOfMonth: kind === 'monthly_day' ? Number(dayOfMonth) : null,
      intervalDays: kind === 'every_n_days' ? Number(intervalDays) : null,
      timeOfDay,
      startDate,
      endDate: endDate === '' ? null : endDate,
      assigneeId: assignee?.id ?? null,
      reviewerId: reviewer?.id ?? null,
    };
    const parsed = rule
      ? updateRecurringRuleSchema.safeParse(body)
      : createRecurringRuleSchema.safeParse({ ...body, projectId });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[i.path.join('.')] ??= i.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setPending(true);
    try {
      if (rule) await recurringApi.update(organization.id, rule.id, parsed.data);
      else await recurringApi.create(organization.id, { ...parsed.data, projectId });
      await queryClient.invalidateQueries({ queryKey: recurringKey(organization.id) });
      toast.success(rule ? 'Recurring task saved' : 'Recurring task created');
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        const next: Record<string, string> = {};
        for (const [k, v] of Object.entries(err.fieldErrors)) next[k] = v[0] ?? '';
        setErrors(next);
      }
      setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{rule ? 'Edit recurring task' : 'New recurring task'}</DialogTitle>
          <DialogDescription>
            Creates a real issue from a template on a schedule, once per period, as you. Times use
            the workspace time zone ({zone}).
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
          <TextField
            label="Name"
            autoFocus
            maxLength={MAX_RECURRING_NAME}
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
          />
          <div className="space-y-1.5">
            <Label htmlFor="recurring-template">Template</Label>
            <SelectField
              id="recurring-template"
              value={templateId}
              onValueChange={setTemplateId}
              placeholder={templates.isPending ? 'Loading templates…' : 'Choose a template'}
              invalid={!!errors.templateId}
              options={(templates.data ?? []).map((t) => ({ value: t.id, label: t.name }))}
            />
            {templates.isError && (
              <p className="text-[13px] text-danger">Templates could not be loaded.</p>
            )}
            {errors.templateId && <p className="text-[13px] text-danger">{errors.templateId}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="recurring-kind">Repeats</Label>
            <SelectField
              id="recurring-kind"
              value={kind}
              onValueChange={(v) => setKind(v as RecurringKind)}
              options={RECURRING_KINDS.map((k) => ({ value: k, label: RECURRING_KIND_LABELS[k] }))}
            />
          </div>
          {kind === 'weekly' && (
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">On these days</legend>
              <div className="flex flex-wrap gap-3 text-sm">
                {WEEKDAY_NAMES.map((day, i) => (
                  <label key={day} className="flex items-center gap-1.5">
                    <Checkbox
                                            checked={weekdays.includes(i + 1)}
                      onCheckedChange={(v) =>
                        setWeekdays((w) => (v === true ? [...w, i + 1] : w.filter((d) => d !== i + 1)))
                      }
                    />
                    {day.slice(0, 3)}
                  </label>
                ))}
              </div>
              {errors.weekdays && <p className="text-[13px] text-danger">{errors.weekdays}</p>}
            </fieldset>
          )}
          {kind === 'monthly_day' && (
            <TextField
              label="Day of the month"
              type="number"
              min={1}
              max={31}
              value={dayOfMonth}
              onChange={(e) => setDayOfMonth(e.target.value)}
              hint="In a shorter month the last day is used."
              error={errors.dayOfMonth}
            />
          )}
          {kind === 'every_n_days' && (
            <TextField
              label="Every how many days"
              type="number"
              min={1}
              max={365}
              value={intervalDays}
              onChange={(e) => setIntervalDays(e.target.value)}
              hint="Counted from the start date."
              error={errors.intervalDays}
            />
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            <TextField
              label="Time"
              type="time"
              value={timeOfDay}
              onChange={(e) => setTimeOfDay(e.target.value)}
              error={errors.timeOfDay}
            />
            <div className="space-y-1.5">
              <Label htmlFor="recurring-startDate">Starts</Label>
              <DatePicker
                id="recurring-startDate"
                value={startDate}
                onChange={setStartDate}
                invalid={Boolean(errors.startDate)}
                aria-describedby={errors.startDate ? 'recurring-startDate-error' : undefined}
              />
              {errors.startDate && (
                <p id="recurring-startDate-error" className="text-[13px] text-danger">
                  {errors.startDate}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="recurring-endDate">Ends (optional)</Label>
              <DatePicker
                id="recurring-endDate"
                value={endDate}
                onChange={setEndDate}
                invalid={Boolean(errors.endDate)}
                aria-describedby={errors.endDate ? 'recurring-endDate-error' : undefined}
                clearable
              />
              {errors.endDate && (
                <p id="recurring-endDate-error" className="text-[13px] text-danger">
                  {errors.endDate}
                </p>
              )}
            </div>
          </div>

          <div aria-live="polite" className="rounded-card border border-border p-3 text-sm">
            <p className="font-medium">Next 5 dates</p>
            {preview === null && (
              <p className="text-[13px] text-muted-foreground">Complete the schedule to see them.</p>
            )}
            {preview !== null && preview.length === 0 && (
              <p className="text-[13px] text-muted-foreground">No dates: the rule has ended.</p>
            )}
            {preview !== null && preview.length > 0 && (
              <ol className="mt-1 space-y-0.5 text-[13px]">
                {preview.map((p) => (
                  <li key={p.key}>{formatDateTime(p.dueAt.toISOString(), zone)}</li>
                ))}
              </ol>
            )}
          </div>

          <PersonField label="Assignee (optional)" value={assignee} onChange={setAssignee} error={errors.assigneeId} />
          <PersonField label="Reviewer (optional)" value={reviewer} onChange={setReviewer} error={errors.reviewerId} />
          <p className="text-[13px] text-muted-foreground">
            If the assignee or reviewer leaves or loses access, the issue is still created, without
            them, and the run history says why.
          </p>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
