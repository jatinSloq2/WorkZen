'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useOrg } from '@/features/organizations/org-context';
import { slackApi, slackKey } from './api';

export function SlackCard() {
  const { organization } = useOrg();
  const status = useQuery({
    queryKey: slackKey(organization.id),
    queryFn: () => slackApi.status(organization.id),
  });
  const connect = useMutation({
    mutationFn: () => slackApi.installUrl(organization.id),
    onSuccess: ({ url }) => window.location.assign(url),
    onError: (err) => toast.error(err.message),
  });
  const data = status.data;
  if (!data) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Slack workspace</CardTitle>
      </CardHeader>
      <CardContent>
        {!data.configured ? (
          <Alert variant="info">Slack is not set up on this server yet.</Alert>
        ) : data.team ? (
          <p className="text-[13px]">
            Connected to <strong>{data.team}</strong>. Choose a channel on each project’s Members
            tab.
          </p>
        ) : (
          <Button loading={connect.isPending} onClick={() => connect.mutate()}>
            Connect Slack
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
