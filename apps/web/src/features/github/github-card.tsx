'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useOrg } from '@/features/organizations/org-context';
import { githubApi, githubKey } from './api';

const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong.');

/** Connecting and the repository list. Turning on and disconnecting are in the list above it. */
export function GithubCard() {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const key = githubKey(organization.id);
  const status = useQuery({ queryKey: key, queryFn: () => githubApi.status(organization.id) });

  const connect = useMutation({
    mutationFn: () => githubApi.installUrl(organization.id),
    onSuccess: ({ url }) => window.location.assign(url),
    onError: (err) => toast.error(messageOf(err)),
  });
  const sync = useMutation({
    mutationFn: () => githubApi.sync(organization.id),
    onSuccess: (data) => queryClient.setQueryData(key, data),
    onError: (err) => toast.error(messageOf(err)),
  });

  const data = status.data;
  if (!data) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>GitHub repositories</CardTitle>
        <CardDescription>
          Turn GitHub on above, connect it, then link repositories from each project.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!data.configured ? (
          <Alert variant="info">GitHub is not set up on this server yet.</Alert>
        ) : data.account ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px]">
                Connected to <strong>{data.account}</strong>
              </p>
              <Button variant="secondary" loading={sync.isPending} onClick={() => sync.mutate()}>
                Refresh list
              </Button>
            </div>
            <ul className="divide-y divide-border-strong">
              {data.repositories.map((r) => (
                <li key={r.id} className="flex items-center gap-2 py-2 text-[13px]">
                  <span className="min-w-0 break-all">{r.fullName}</span>
                  {r.private && <Badge>Private</Badge>}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <Button loading={connect.isPending} onClick={() => connect.mutate()}>
            Connect GitHub
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
