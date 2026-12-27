'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { SelectField } from '@/components/ui/select';
import { useOrg } from '@/features/organizations/org-context';
import { githubApi, githubKey } from './api';

/** The repositories of one project. Nothing is shown until GitHub is connected. */
export function ProjectRepositoriesCard({ projectId }: { projectId: string }) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const [removing, setRemoving] = useState<string | null>(null);
  const key = githubKey(organization.id, 'project', projectId);
  const query = useQuery({
    queryKey: key,
    queryFn: () => githubApi.project(organization.id, projectId),
  });
  const link = useMutation({
    mutationFn: (repositoryId: string) => githubApi.link(organization.id, projectId, repositoryId),
    onSuccess: (data) => queryClient.setQueryData(key, data),
    onError: (err) => toast.error(err.message),
  });
  const data = query.data;
  if (!data?.active) return null;

  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle>Repositories</CardTitle>
        <CardDescription>Branches and pull requests appear on this project’s issues.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {data.linked.length === 0 && (
          <p className="text-[13px] text-muted-foreground">No repository linked yet.</p>
        )}
        <ul className="divide-y divide-border-strong">
          {data.linked.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 py-2 text-[13px]">
              <span className="min-w-0 flex-1 break-all">
                {r.fullName}
                {r.linkedBy && (
                  <span className="block text-xs text-muted-foreground">Linked by {r.linkedBy}</span>
                )}
              </span>
              {data.canManage && (
                <Button variant="secondary" onClick={() => setRemoving(r.id)}>
                  Unlink
                </Button>
              )}
            </li>
          ))}
        </ul>
        {data.canManage && data.available.length > 0 && (
          <SelectField
            aria-label="Link a repository"
            value=""
            onValueChange={(id) => id && link.mutate(id)}
            options={[
              { value: '', label: 'Link a repository…' },
              ...data.available.map((r) => ({ value: r.id, label: r.fullName })),
            ]}
          />
        )}
      </CardContent>
      <ConfirmationDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Unlink repository?"
        description="Its branches and pull requests are removed from this project’s issues."
        confirmLabel="Unlink"
        onConfirm={async () => {
          if (!removing) return;
          const next = await githubApi.unlink(organization.id, projectId, removing);
          queryClient.setQueryData(key, next);
        }}
      />
    </Card>
  );
}
