'use client';

import { createIssueSchema } from '@work/shared';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { issuesApi } from '@/features/issues/api';
import { useIssueCache } from '@/features/issues/hooks';
import { ApiError } from '@/lib/api-client';

/**
 * Adds an issue to the top of a column: type a title, press Enter, and the field stays open for
 * the next one. Only Backlog and To Do columns offer it, because a new issue can only start there.
 * Anything else the form needs (a required custom field, say) comes back as an error with a way
 * into the full form.
 */
export function QuickCreate({
  orgId,
  projectId,
  statusId,
  statusName,
  onClose,
  onOpenForm,
}: {
  orgId: string;
  projectId: string;
  statusId: string;
  statusName: string;
  onClose: () => void;
  onOpenForm: () => void;
}) {
  const cache = useIssueCache(orgId);
  const [title, setTitle] = React.useState('');
  const [error, setError] = React.useState<string>();
  const [pending, setPending] = React.useState(false);
  const ref = React.useRef<HTMLInputElement>(null);

  async function submit() {
    // The same schema the full form uses, so the defaults and the title rules are identical.
    const parsed = createIssueSchema.safeParse({ projectId, statusId, title });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Enter a title');
    setPending(true);
    setError(undefined);
    try {
      const issue = await issuesApi.create(orgId, parsed.data);
      cache.set(issue);
      setTitle('');
      ref.current?.focus();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? (err.fieldErrors?.title?.[0] ?? err.message)
          : 'Could not create the issue',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-2 rounded-card border border-border-strong bg-surface p-2">
      <input
        ref={ref}
        autoFocus
        value={title}
        disabled={pending}
        aria-label={`New issue in ${statusName}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'quick-create-error' : undefined}
        placeholder="Issue title"
        maxLength={200}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void submit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          }
        }}
        className="h-9 w-full rounded-input border border-border bg-background px-2.5 text-[13px] text-foreground outline-none placeholder:text-subtle focus-visible:border-primary"
      />
      {error && (
        <p id="quick-create-error" role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
      <div className="flex items-center gap-1.5">
        <Button size="sm" loading={pending} onClick={() => void submit()}>
          Add
        </Button>
        <Button size="sm" variant="ghost" onClick={onOpenForm}>
          More options
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  );
}
