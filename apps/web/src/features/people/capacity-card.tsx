'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DEFAULT_WORKING_DAYS,
  MAX_WEEKLY_HOURS,
  WEEKDAY_NAMES,
  setCapacitySchema,
  todayIn,
  type CapacityEntryDto,
} from '@work/shared';
import { Clock, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { BentoCard } from '@/components/layout/bento';
import { EmptyState } from '@/components/layout/states';
import { TextField } from '@/components/text-field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { formatDateOnly, formatHours } from '@/lib/format';
import { peopleApi } from './api';

const capacityKey = (orgId: string, memberId: string) => ['capacity', orgId, memberId] as const;

/**
 * Weekly hours with effective dates. The hours in force today are the latest entry that has started;
 * later entries are scheduled changes. Only rendered for people who may see this person's capacity.
 */
export function CapacityCard({ memberId, name }: { memberId: string; name: string }) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const key = capacityKey(organization.id, memberId);
  const capacity = useQuery({
    queryKey: key,
    queryFn: () => peopleApi.capacity(organization.id, memberId),
  });

  const [hours, setHours] = useState('');
  const [from, setFrom] = useState(() => todayIn(organization.timezone));
  const [days, setDays] = useState<number[]>(DEFAULT_WORKING_DAYS);
  const [errors, setErrors] = useState<{
    hoursPerWeek?: string;
    effectiveFrom?: string;
    workingDays?: string;
  }>({});
  const [formError, setFormError] = useState<string>();

  const set = useMutation({
    mutationFn: (body: { hoursPerWeek: number; effectiveFrom: string; workingDays?: number[] }) =>
      peopleApi.setCapacity(organization.id, memberId, body),
    onSuccess: (data) => {
      queryClient.setQueryData(key, data);
      toast.success('Capacity saved');
      setHours('');
    },
  });
  const remove = useMutation({
    mutationFn: (entry: CapacityEntryDto) =>
      peopleApi.removeCapacity(organization.id, memberId, entry.id),
    onSuccess: (data) => {
      queryClient.setQueryData(key, data);
      toast.success('Entry removed');
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Something went wrong'),
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(undefined);
    const parsed = setCapacitySchema.safeParse({
      hoursPerWeek: hours.trim() === '' ? undefined : Number(hours),
      effectiveFrom: from,
      workingDays: days,
    });
    if (!parsed.success) {
      const next: typeof errors = {};
      for (const i of parsed.error.issues)
        next[String(i.path[0]) as keyof typeof next] ??= i.message;
      setErrors(next);
      return;
    }
    try {
      await set.mutateAsync(parsed.data);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    }
  }

  const data = capacity.data;
  return (
    <BentoCard
      span={12}
      title="Weekly capacity"
      description="Hours available for work each week. Workload in a later phase compares this with assigned estimates."
    >
      {capacity.isPending ? (
        <Skeleton className="h-24" />
      ) : capacity.isError ? (
        <EmptyState
          title="We couldn’t load capacity"
          action={<Button onClick={() => capacity.refetch()}>Try again</Button>}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div className="space-y-4">
            <div>
              <p className="text-[2.25rem] font-bold leading-none tabular-nums">
                {data!.current ? formatHours(data!.current.hoursPerWeek) : '—'}
                <span className="ml-1.5 text-sm font-semibold text-muted-foreground">
                  hours / week
                </span>
              </p>
              <p className="mt-1.5 text-[13px] text-muted-foreground">
                {data!.current
                  ? `In force since ${formatDateOnly(data!.current.effectiveFrom)}`
                  : `No capacity has started for ${name} yet`}
              </p>
              {data!.next && (
                <p className="mt-2 flex items-center gap-2 text-[13px]">
                  <Badge tone="info">Scheduled</Badge>
                  {formatHours(data!.next.hoursPerWeek)} h from{' '}
                  {formatDateOnly(data!.next.effectiveFrom)}
                </p>
              )}
            </div>

            {data!.canManage && (
              <form
                onSubmit={submit}
                className="space-y-3 rounded-card border border-border p-4"
                noValidate
              >
                <p className="text-[13px] font-semibold">Set capacity</p>
                {formError && <Alert variant="error">{formError}</Alert>}
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField
                    label="Hours per week"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={MAX_WEEKLY_HOURS}
                    step="0.25"
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                    error={errors.hoursPerWeek}
                  />
                  <div className="space-y-1.5">
                    <Label htmlFor="capacity-from">Effective from</Label>
                    <DatePicker
                      id="capacity-from"
                      value={from}
                      onChange={setFrom}
                      invalid={Boolean(errors.effectiveFrom)}
                    />
                    {errors.effectiveFrom && (
                      <p className="text-[13px] text-danger">{errors.effectiveFrom}</p>
                    )}
                  </div>
                </div>
                <fieldset className="space-y-1.5">
                  <legend className="text-[13px] font-semibold">Working days</legend>
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                    {WEEKDAY_NAMES.map((day, i) => {
                      const n = i + 1;
                      return (
                        <label key={day} className="flex items-center gap-1.5 text-[13px]">
                          <input
                            type="checkbox"
                            className="size-4 rounded border-border"
                            checked={days.includes(n)}
                            onChange={(e) =>
                              setDays((cur) =>
                                e.target.checked ? [...cur, n].sort() : cur.filter((d) => d !== n),
                              )
                            }
                          />
                          {day.slice(0, 3)}
                        </label>
                      );
                    })}
                  </div>
                  {errors.workingDays && (
                    <p className="text-[13px] text-danger">{errors.workingDays}</p>
                  )}
                  <p className="text-[13px] text-muted-foreground">
                    Weekly hours are spread over these days. Holidays and leave on other days take
                    nothing off.
                  </p>
                </fieldset>
                <p className="text-[13px] text-muted-foreground">
                  An entry with the same date replaces the old one.
                </p>
                <Button type="submit" variant="secondary" loading={set.isPending}>
                  Save capacity
                </Button>
              </form>
            )}
          </div>

          <div>
            <p className="mb-2 text-[13px] font-semibold">History</p>
            {data!.entries.length === 0 ? (
              <EmptyState icon={Clock} title="No entries yet" className="py-6" />
            ) : (
              <ul className="divide-y divide-divider rounded-card border border-border">
                {data!.entries.map((e) => {
                  const state =
                    data!.current?.id === e.id
                      ? 'Current'
                      : e.effectiveFrom > todayIn(organization.timezone)
                        ? 'Scheduled'
                        : 'Past';
                  return (
                    <li
                      key={e.id}
                      className="flex items-center justify-between gap-3 px-3 py-2.5 text-[13px]"
                    >
                      <span className="tabular-nums">
                        <span className="font-semibold">{formatHours(e.hoursPerWeek)} h</span> from{' '}
                        {formatDateOnly(e.effectiveFrom)}
                        <span className="ml-2 text-muted-foreground">
                          {e.workingDays.map((d) => WEEKDAY_NAMES[d - 1]!.slice(0, 3)).join(' ')}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <Badge
                          tone={
                            state === 'Current'
                              ? 'success'
                              : state === 'Scheduled'
                                ? 'info'
                                : 'neutral'
                          }
                        >
                          {state}
                        </Badge>
                        {data!.canManage && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Remove the entry from ${formatDateOnly(e.effectiveFrom)}`}
                            disabled={remove.isPending}
                            onClick={() => remove.mutate(e)}
                          >
                            <Trash2 className="size-4" aria-hidden />
                          </Button>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </BentoCard>
  );
}
