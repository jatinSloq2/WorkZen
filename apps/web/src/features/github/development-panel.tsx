'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, GitBranch, GitPullRequest, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { SelectField } from '@/components/ui/select';
import { useOrg } from '@/features/organizations/org-context';
import { githubApi, githubKey, type Development } from './api';

const STATE = {
  open: { label: 'Open', tone: 'success' },
  draft: { label: 'Draft', tone: 'neutral' },
  merged: { label: 'Merged', tone: 'warning' },
  closed: { label: 'Closed', tone: 'danger' },
} as const;

/** Branches and pull requests of one issue. Hidden until its project has a repository. */
export function DevelopmentPanel({ issueKey }: { issueKey: string }) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const key = githubKey(organization.id, 'issue', issueKey);
  const [repositoryId, setRepositoryId] = useState('');
  const query = useQuery({ queryKey: key, queryFn: () => githubApi.issue(organization.id, issueKey) });
  const branches = useQuery({
    queryKey: [...key, 'branches', repositoryId],
    queryFn: () => githubApi.branches(organization.id, issueKey, repositoryId),
    enabled: Boolean(repositoryId),
  });
  const save = (data: Development) => queryClient.setQueryData(key, data);
  const add = useMutation({
    mutationFn: (name: string) =>
      githubApi.addBranch(organization.id, issueKey, { repositoryId, name }),
    onSuccess: (data) => {
      save(data);
      setRepositoryId('');
    },
    onError: (err) => toast.error(err.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => githubApi.removeBranch(organization.id, issueKey, id),
    onSuccess: save,
    onError: (err) => toast.error(err.message),
  });

  const data = query.data;
  if (!data?.available) return null;

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success('Branch name copied');
    } catch {
      toast.error('Could not copy');
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Development</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-[13px]">
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 break-all font-mono text-xs">{data.suggestedBranch}</code>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Copy branch name"
            onClick={() => copy(data.suggestedBranch)}
          >
            <Copy className="size-4" aria-hidden />
          </Button>
        </div>

        {data.pullRequests.map((p) => (
          <div key={p.id} className="flex items-start gap-2">
            <GitPullRequest className="mt-0.5 size-4 shrink-0" aria-hidden />
            <a
              href={p.url}
              target="_blank"
              rel="noreferrer"
              className="min-w-0 flex-1 break-words hover:underline"
            >
              {p.title}
              <span className="block text-xs text-muted-foreground">
                {p.repository} #{p.number} by {p.author}
              </span>
            </a>
            <Badge tone={STATE[p.state].tone}>{STATE[p.state].label}</Badge>
          </div>
        ))}

        {data.branches.map((b) => (
          <div key={b.id} className="flex items-center gap-2">
            <GitBranch className="size-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 break-all">
              {b.name}
              <span className="block text-xs text-muted-foreground">{b.repository}</span>
            </span>
            {data.canEdit && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Unlink ${b.name}`}
                onClick={() => remove.mutate(b.id)}
              >
                <X className="size-4" aria-hidden />
              </Button>
            )}
          </div>
        ))}

        {data.canEdit && (
          <div className="space-y-2">
            <SelectField
              aria-label="Repository"
              value={repositoryId}
              onValueChange={setRepositoryId}
              options={[
                { value: '', label: 'Link an existing branch…' },
                ...data.repositories.map((r) => ({ value: r.id, label: r.fullName })),
              ]}
            />
            {repositoryId && (
              <SelectField
                aria-label="Branch"
                value=""
                onValueChange={(name) => name && add.mutate(name)}
                options={[
                  { value: '', label: branches.isPending ? 'Loading branches…' : 'Choose a branch' },
                  ...(branches.data ?? []).map((n) => ({ value: n, label: n })),
                ]}
              />
            )}
            {branches.isError && <p className="text-danger">{branches.error.message}</p>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
