'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AUDIT_RETENTION_MIN_DAYS } from '@work/shared';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { SelectField } from '@/components/ui/select';
import { TextField } from '@/components/text-field';
import { ApiError } from '@/lib/api-client';
import { activityApi } from './api';

/** How long the activity log is kept. Owners and admins only; the page hides this for others. */
export function RetentionCard({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const retention = useQuery({
    queryKey: ['audit-retention', orgId],
    queryFn: () => activityApi.getRetention(orgId),
  });
  const [mode, setMode] = useState<'forever' | 'days'>('forever');
  const [days, setDays] = useState('730');
  const [error, setError] = useState<string>();
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!retention.data) return;
    setMode(retention.data.days === null ? 'forever' : 'days');
    if (retention.data.days !== null) setDays(String(retention.data.days));
  }, [retention.data]);

  const save = useMutation({
    mutationFn: (value: number | null) => activityApi.setRetention(orgId, { days: value }),
    onSuccess: async () => {
      setError(undefined);
      await queryClient.invalidateQueries({ queryKey: ['audit-retention', orgId] });
      await queryClient.invalidateQueries({ queryKey: ['activity', orgId] });
      toast.success('Retention saved');
    },
    onError: (err) =>
      setError(
        err instanceof ApiError ? (err.fieldErrors?.days?.[0] ?? err.message) : 'Something went wrong.',
      ),
  });

  const min = retention.data?.minDays ?? AUDIT_RETENTION_MIN_DAYS;
  const value = mode === 'forever' ? null : Number(days);
  const valid = value === null || (Number.isInteger(value) && value >= min);
  const unchanged = retention.data ? retention.data.days === value : true;
  // Only a shorter period can delete anything that exists today.
  const deletesMore =
    value !== null && (retention.data?.days === null || (retention.data && value < retention.data.days));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) {
      setError(`Keep entries for at least ${min} days.`);
      return;
    }
    if (deletesMore) setConfirming(true);
    else save.mutate(value);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Keep the activity log for</CardTitle>
        <CardDescription>
          Choose how long entries are kept. The minimum is {min} days. A background job removes
          older entries.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Alert variant="warning">
            <p>
              Deleted entries cannot be recovered. Once an entry is past the period you choose, it
              is gone for good, including from exports.
            </p>
          </Alert>
          {error && <Alert variant="error">{error}</Alert>}
          <div className="flex flex-wrap items-end gap-3">
            <SelectField
              aria-label="Retention"
              value={mode}
              onValueChange={(v) => setMode(v as 'forever' | 'days')}
              className="w-full sm:w-56"
              options={[
                { value: 'forever', label: 'Keep forever' },
                { value: 'days', label: 'Keep for a number of days' },
              ]}
            />
            {mode === 'days' && (
              <div className="w-full sm:w-40">
                <TextField
                  label="Days"
                  type="number"
                  min={min}
                  step={1}
                  inputMode="numeric"
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                />
              </div>
            )}
            <Button type="submit" loading={save.isPending} disabled={!retention.data || unchanged}>
              Save
            </Button>
          </div>
        </form>
        <ConfirmationDialog
          open={confirming}
          onOpenChange={setConfirming}
          title="Delete older activity entries?"
          description={`Entries older than ${days} days will be deleted permanently within a few hours. This cannot be undone.`}
          confirmLabel="Save and delete older entries"
          onConfirm={() => save.mutateAsync(value)}
        />
      </CardContent>
    </Card>
  );
}
