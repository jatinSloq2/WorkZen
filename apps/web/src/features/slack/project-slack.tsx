'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { SelectField } from '@/components/ui/select';
import { useOrg } from '@/features/organizations/org-context';
import { SLACK_EVENTS, slackApi, slackKey, type ProjectChannel, type SlackEvent } from './api';

/** The Slack channel of one project. Nothing is shown until Slack is connected. */
export function ProjectSlackCard({ projectId }: { projectId: string }) {
  const { organization } = useOrg();
  const query = useQuery({
    queryKey: slackKey(organization.id, 'project', projectId),
    queryFn: () => slackApi.project(organization.id, projectId),
  });
  const data = query.data;
  if (!data?.active) return null;
  // Keyed, so the form starts again from what was saved.
  return <Form key={JSON.stringify(data.link)} projectId={projectId} data={data} />;
}

function Form({ projectId, data }: { projectId: string; data: ProjectChannel }) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const [channelId, setChannelId] = useState(data.link?.channelId ?? '');
  const [events, setEvents] = useState<SlackEvent[]>(
    data.link?.events ?? ['blocker_raised', 'review_requested', 'review_decided', 'done'],
  );
  const done = (next: ProjectChannel) =>
    queryClient.setQueryData(slackKey(organization.id, 'project', projectId), next);
  const save = useMutation({
    mutationFn: () => slackApi.save(organization.id, projectId, { channelId, events }),
    onSuccess: (next) => {
      done(next);
      toast.success('Slack channel saved');
    },
    onError: (err) => toast.error(err.message),
  });
  const remove = useMutation({
    mutationFn: () => slackApi.remove(organization.id, projectId),
    onSuccess: done,
    onError: (err) => toast.error(err.message),
  });

  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle>Slack</CardTitle>
        <CardDescription>
          {data.link ? `Posting to #${data.link.channelName}.` : 'No channel chosen.'}
        </CardDescription>
      </CardHeader>
      {data.canManage && (
        <CardContent className="space-y-3">
          {data.link?.problem && (
            <Alert variant="error">
              Slack refused the last message ({data.link.problem}). Invite the app to the channel or
              choose another.
            </Alert>
          )}
          {data.isPrivate && (
            <Alert variant="info">
              This project is private. Everyone in the chosen channel will see its issue titles.
            </Alert>
          )}
          <SelectField
            aria-label="Channel"
            value={channelId}
            onValueChange={setChannelId}
            options={[
              { value: '', label: 'Choose a channel…' },
              ...data.channels.map((c) => ({
                value: c.id,
                label: `#${c.name}${c.isPrivate ? ' (private)' : ''}`,
              })),
            ]}
          />
          <fieldset className="space-y-2">
            <legend className="mb-2 text-[13px] font-semibold">Post when</legend>
            {SLACK_EVENTS.map((e) => (
              <label key={e.id} className="flex items-center gap-2.5 text-[13px]">
                <Checkbox
                  checked={events.includes(e.id)}
                  onCheckedChange={(on) =>
                    setEvents((all) =>
                      on === true ? [...all, e.id] : all.filter((x) => x !== e.id),
                    )
                  }
                />
                {e.label}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <Button
              loading={save.isPending}
              disabled={!channelId || events.length === 0}
              onClick={() => save.mutate()}
            >
              Save
            </Button>
            {data.link && (
              <Button variant="secondary" loading={remove.isPending} onClick={() => remove.mutate()}>
                Stop posting
              </Button>
            )}
          </div>
        </CardContent>
      )}
    </Card>
  );
}
