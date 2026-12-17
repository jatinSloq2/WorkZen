'use client';

import { useMutation } from '@tanstack/react-query';
import type { IssueDetailDto } from '@work/shared';
import Link from 'next/link';
import { useState } from 'react';
import { TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import type { ApiError } from '@/lib/api-client';
import { issuesApi } from './api';
import { useIssueCache } from './hooks';

/**
 * Shows the issue's parent (the epic or task it belongs to) and, for people who can edit, lets
 * them put it under another issue by key, or take it out. The server checks the depth limit, the
 * project and loops, and answers with a message that is shown here.
 */
export function ParentField({ issue }: { issue: IssueDetailDto }) {
  const { organization } = useOrg();
  const cache = useIssueCache(organization.id);
  const [editing, setEditing] = useState(false);
  const [key, setKey] = useState('');
  const [error, setError] = useState<string>();

  const save = useMutation({
    mutationFn: async (next: string | null) => {
      if (next === null) return issuesApi.update(organization.id, issue.id, { parentId: null });
      const target = await issuesApi.get(organization.id, next.trim());
      return issuesApi.update(organization.id, issue.id, { parentId: target.id });
    },
    onSuccess: (updated) => {
      cache.set(updated);
      setEditing(false);
      setKey('');
      setError(undefined);
    },
    onError: (err) => {
      const e = err as ApiError;
      setError(e.fieldErrors?.parentId?.[0] ?? e.fieldErrors?.projectId?.[0] ?? e.message);
    },
  });

  return (
    <div className="space-y-1.5">
      <Label>Parent</Label>
      {issue.parent ? (
        <Link
          href={workspacePath(organization.slug, `/issues/${issue.parent.key}`)}
          className="block truncate text-[13px] font-semibold hover:underline"
        >
          {issue.parent.key}: {issue.parent.title}
        </Link>
      ) : (
        <p className="text-[13px] text-muted-foreground">None</p>
      )}
      {issue.access.canEdit &&
        (editing ? (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (key.trim()) save.mutate(key);
            }}
          >
            <TextField
              label="Parent issue key"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="e.g. WZ-3"
              className="font-mono"
              error={error}
            />
            <div className="flex gap-2">
              <Button type="submit" size="sm" loading={save.isPending}>
                Save
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditing(false);
                  setError(undefined);
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
              {issue.parent ? 'Change parent' : 'Set parent'}
            </Button>
            {issue.parent && (
              <Button
                size="sm"
                variant="ghost"
                loading={save.isPending}
                onClick={() => save.mutate(null)}
              >
                Remove parent
              </Button>
            )}
          </div>
        ))}
      {!editing && error && <p className="text-[13px] text-danger">{error}</p>}
    </div>
  );
}
