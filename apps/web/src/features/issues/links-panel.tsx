'use client';

import { useMutation } from '@tanstack/react-query';
import {
  ISSUE_LINK_LABELS,
  ISSUE_LINK_TYPES,
  type IssueDetailDto,
  type IssueLinkType,
} from '@work/shared';
import { Link2, X } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { BentoCard } from '@/components/layout/bento';
import { TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/select';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { issuesApi } from './api';
import { IssueStatusBadge } from './badges';
import { useIssueCache } from './hooks';

/** Blocks, blocked by and related links. The other issue is typed as its key, such as WZ-12. */
export function LinksPanel({ issue }: { issue: IssueDetailDto }) {
  const { organization } = useOrg();
  const cache = useIssueCache(organization.id);
  const [type, setType] = useState<IssueLinkType>('blocks');
  const [other, setOther] = useState('');
  const [error, setError] = useState<string>();

  const add = useMutation({
    mutationFn: () => issuesApi.addLink(organization.id, issue.id, { issue: other, type }),
    onSuccess: (updated) => {
      cache.set(updated);
      setOther('');
      setError(undefined);
    },
    onError: (err) => {
      const e = err as ApiError;
      setError(e.fieldErrors?.issue?.[0] ?? e.message);
    },
  });
  const remove = useMutation({
    mutationFn: (linkId: string) => issuesApi.removeLink(organization.id, issue.id, linkId),
    onSuccess: cache.set,
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not remove it'),
  });

  const blockedByOpen = issue.links.filter(
    (l) => l.type === 'blocked_by' && l.issue.status.category !== 'done',
  );

  return (
    <BentoCard span={12} title="Links">
      {blockedByOpen.length > 0 && (
        <p className="mb-3 rounded-input border border-warning/50 bg-warning/10 px-3 py-2 text-[13px]">
          Waiting on {blockedByOpen.map((l) => l.issue.key).join(', ')}.
        </p>
      )}
      {issue.links.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">No linked issues.</p>
      ) : (
        <ul className="divide-y divide-divider">
          {issue.links.map((l) => (
            <li key={l.id} className="flex items-center gap-3 py-2 text-[13px]">
              <span className="w-24 shrink-0 text-xs text-muted-foreground">
                {ISSUE_LINK_LABELS[l.type]}
              </span>
              <span className="font-mono text-xs font-semibold text-muted-foreground">
                {l.issue.key}
              </span>
              <Link
                href={workspacePath(organization.slug, `/issues/${l.issue.key}`)}
                className="min-w-0 flex-1 truncate font-semibold hover:underline"
              >
                {l.issue.title}
              </Link>
              <IssueStatusBadge status={l.issue.status} />
              {issue.access.canEdit && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove link to ${l.issue.key}`}
                  onClick={() => remove.mutate(l.id)}
                >
                  <X className="size-4" aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {issue.access.canEdit && (
        <form
          className="mt-4 flex flex-wrap items-start gap-3 border-t border-divider pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (other.trim()) add.mutate();
          }}
        >
          <SelectField
            aria-label="Kind of link"
            value={type}
            onValueChange={(v) => setType(v as IssueLinkType)}
            className="w-full sm:w-40"
            options={ISSUE_LINK_TYPES.map((t) => ({ value: t, label: ISSUE_LINK_LABELS[t] }))}
          />
          <div className="min-w-48 flex-1">
            <TextField
              label="Issue key"
              value={other}
              onChange={(e) => setOther(e.target.value)}
              placeholder="e.g. WZ-12"
              className="font-mono"
              error={error}
            />
          </div>
          <Button
            type="submit"
            variant="secondary"
            loading={add.isPending}
            className="mt-[1.65rem]"
          >
            <Link2 className="size-4" aria-hidden /> Add link
          </Button>
        </form>
      )}
    </BentoCard>
  );
}
