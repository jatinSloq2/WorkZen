'use client';

import { decideTimeOffSchema, type TimeOffDto } from '@work/shared';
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
import { Textarea } from '@/components/ui/textarea';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { timeOffApi } from './api';

/** Rejects a request with an optional note, which the person sees beside the decision. */
export function RejectDialog({
  entry,
  dates,
  onClose,
  onDone,
}: {
  entry: TimeOffDto;
  /** The request's dates, already formatted. */
  dates: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { organization } = useOrg();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    setFormError(undefined);
    const parsed = decideTimeOffSchema.safeParse({ decision: 'rejected', note });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    setPending(true);
    try {
      await timeOffApi.decide(organization.id, entry.id, parsed.data);
      toast.success('Time off rejected');
      onDone();
      onClose();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      // Someone else may have decided it first; show what is stored now.
      onDone();
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Reject this request?</DialogTitle>
          <DialogDescription>
            {entry.member.name}, {dates}.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
          <div className="space-y-1.5">
            <Label htmlFor="reject-note">Note (optional)</Label>
            <Textarea
              id="reject-note"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Why, or what to try instead"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'reject-note-error' : undefined}
            />
            {error && (
              <p id="reject-note-error" className="text-[13px] text-danger">
                {error}
              </p>
            )}
            <p className="text-[13px] text-muted-foreground">{entry.member.name} sees this note.</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Rejecting…' : 'Reject request'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
