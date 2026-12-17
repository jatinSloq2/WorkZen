'use client';

import { useMutation } from '@tanstack/react-query';
import type { WorkloadIssueDto } from '@work/shared';
import { useState } from 'react';
import { toast } from 'sonner';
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
import { issuesApi } from '@/features/issues/api';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { AssignCapacityHint } from './assign-capacity-hint';

/** Moves one issue to someone else with the ordinary assign endpoint, after showing the effect. */
export function ReassignDialog({
  issue,
  fromId,
  assignees,
  onClose,
  onDone,
}: {
  issue: WorkloadIssueDto;
  fromId: string;
  assignees: { id: string; name: string }[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { organization } = useOrg();
  const options = assignees.filter((a) => a.id !== fromId);
  const [target, setTarget] = useState('');
  const [error, setError] = useState<string>();
  const assign = useMutation({
    mutationFn: () => issuesApi.assign(organization.id, issue.id, { assigneeId: target }),
    onSuccess: () => {
      toast.success(`${issue.key} reassigned`);
      onDone();
      onClose();
    },
    onError: (err) =>
      setError(
        err instanceof ApiError
          ? (err.fieldErrors?.assigneeId?.[0] ?? err.message)
          : 'Could not reassign. Try again.',
      ),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Reassign {issue.key}</DialogTitle>
          <DialogDescription>{issue.title}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {error && <Alert variant="error">{error}</Alert>}
          <div className="space-y-1.5">
            <Label htmlFor="reassign-to">Move to</Label>
            <SelectField
              id="reassign-to"
              value={target}
              onValueChange={(v) => {
                setTarget(v);
                setError(undefined);
              }}
              placeholder="Choose someone"
              options={options.map((a) => ({ value: a.id, label: a.name }))}
            />
          </div>
          <AssignCapacityHint
            assigneeId={target || null}
            issueId={issue.id}
            estimateHours={issue.estimateHours}
            dueDate={issue.dueDate}
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!target || assign.isPending}
            onClick={() => assign.mutate()}
          >
            {assign.isPending ? 'Reassigning…' : 'Reassign'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
