'use client';

import { MAX_TRANSITION_REASON } from '@work/shared';
import * as React from 'react';
import { TextareaField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { AskReason } from './reason';

type Pending = { message: string; count?: number; resolve: (reason: string | null) => void };

/**
 * The one dialog that asks why work is going back. Used by the issue page, the board, the palette
 * and the bulk bar. Show `dialog` once next to the component that calls `ask`.
 *
 *   const { ask, dialog } = useReasonPrompt();
 *   await runWithReason(send, ask);
 */
export function useReasonPrompt() {
  const [pending, setPending] = React.useState<Pending | null>(null);
  const ask = React.useCallback<AskReason>(
    (prompt) => new Promise((resolve) => setPending({ ...prompt, resolve })),
    [],
  );
  const finish = (reason: string | null) => {
    pending?.resolve(reason);
    setPending(null);
  };
  const dialog = <ReasonDialog pending={pending} onFinish={finish} />;
  return { ask, dialog };
}

function ReasonDialog({
  pending,
  onFinish,
}: {
  pending: Pending | null;
  onFinish: (reason: string | null) => void;
}) {
  const [reason, setReason] = React.useState('');
  const [error, setError] = React.useState<string>();
  React.useEffect(() => {
    if (pending) {
      setReason('');
      setError(undefined);
    }
  }, [pending]);

  function submit() {
    const text = reason.trim();
    if (!text) return setError('Give a reason');
    if (text.length > MAX_TRANSITION_REASON) {
      return setError(`Use ${MAX_TRANSITION_REASON} characters or fewer`);
    }
    onFinish(text);
  }

  return (
    <Dialog open={pending !== null} onOpenChange={(open) => !open && onFinish(null)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Why is this going back?</DialogTitle>
          <DialogDescription>
            {pending?.count && pending.count > 1
              ? `${pending.count} issues are moving back. The reason is saved in each issue’s history.`
              : (pending?.message ?? 'The reason is saved in the issue’s history.')}
          </DialogDescription>
        </DialogHeader>
        <TextareaField
          label="Reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          error={error}
          rows={3}
          autoFocus
          maxLength={MAX_TRANSITION_REASON}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit();
          }}
        />
        <DialogFooter>
          <Button variant="ghost" onClick={() => onFinish(null)}>
            Cancel
          </Button>
          <Button onClick={submit}>Move back</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
