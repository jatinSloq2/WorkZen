'use client';

import type { IssueDetailDto } from '@work/shared';
import * as React from 'react';
import { toast } from 'sonner';
import { issuesApi } from './api';
import { useIssueCache } from './hooks';
import { messageOf, ReasonCancelled, runWithReason } from './reason';
import { useReasonPrompt } from './reason-dialog';

/**
 * Changes one issue's status through the single transition endpoint. When the server wants a
 * reason, the shared dialog opens and the change is retried with it. A refusal shows its reason in
 * a toast; cancelling the dialog changes nothing and says nothing.
 *
 *   const { change, dialog } = useStatusChange(orgId);
 *   change(issue.id, statusId);   // and render {dialog} once
 */
export function useStatusChange(orgId: string) {
  const cache = useIssueCache(orgId);
  const { ask, dialog } = useReasonPrompt();
  const [pending, setPending] = React.useState(false);

  const change = React.useCallback(
    async (issueRef: string, statusId: string): Promise<IssueDetailDto | null> => {
      setPending(true);
      try {
        const issue = await runWithReason(
          (reason) => issuesApi.transition(orgId, issueRef, { statusId, ...(reason ? { reason } : {}) }),
          ask,
        );
        cache.set(issue);
        return issue;
      } catch (err) {
        if (!(err instanceof ReasonCancelled)) toast.error(messageOf(err));
        return null;
      } finally {
        setPending(false);
      }
    },
    [orgId, ask, cache],
  );

  return { change, pending, dialog };
}
