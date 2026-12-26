'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { TextField } from '@/components/text-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SelectField } from '@/components/ui/select';
import { useOrg } from '@/features/organizations/org-context';
import { projectsApi } from '@/features/projects/api';
import { ApiError } from '@/lib/api-client';
import { WEBHOOK_EVENTS, webhooksApi, webhooksKey, type WebhookDto, type WebhookEvent } from './api';
import { EVENT_LABELS, urlProblem } from './model';

/**
 * Creates a webhook, or edits one when `webhook` is given. After creating, it shows the signing
 * secret once. The secret lives only in this component. Mount it only while it is open.
 */
export function WebhookDialog({ webhook, onClose }: { webhook?: WebhookDto; onClose: () => void }) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const [name, setName] = useState(webhook?.name ?? '');
  const [url, setUrl] = useState(webhook?.url ?? '');
  const [events, setEvents] = useState<WebhookEvent[]>(webhook?.events ?? ['issue.status_changed']);
  const [projectId, setProjectId] = useState('');
  const [secret, setSecret] = useState<string>();

  const projects = useQuery({
    queryKey: ['webhooks', 'projects', organization.id],
    queryFn: () => projectsApi.list(organization.id, { pageSize: 100 }),
    enabled: !webhook,
  });

  const save = useMutation({
    mutationFn: async () => {
      const body = { name: name.trim(), url: url.trim(), events };
      if (webhook) {
        await webhooksApi.update(organization.id, webhook.id, body);
        return undefined;
      }
      return webhooksApi.create(organization.id, { ...body, projectId: projectId || null });
    },
    // The answer can hold the secret, so it must not stay in the mutation cache.
    gcTime: 0,
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: webhooksKey(organization.id) });
      if (result) setSecret(result.secret);
      else onClose();
    },
  });

  const error = save.error;
  const fieldError = (field: string) =>
    error instanceof ApiError ? error.fieldErrors?.[field]?.[0] : undefined;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!save.isPending) save.mutate();
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success('Secret copied');
    } catch {
      toast.error('Could not copy. Select the secret and copy it yourself.');
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        hideClose={Boolean(secret)}
        onInteractOutside={(e) => secret && e.preventDefault()}
        onEscapeKeyDown={(e) => secret && e.preventDefault()}
      >
        {secret ? (
          <>
            <DialogHeader>
              <DialogTitle>Copy the signing secret now</DialogTitle>
              <DialogDescription>
                Your receiver uses it to check that events come from Workhuddle. It is not shown
                again.
              </DialogDescription>
            </DialogHeader>
            <Input
              aria-label="Signing secret"
              readOnly
              value={secret}
              className="font-mono"
              onFocus={(e) => e.currentTarget.select()}
            />
            <DialogFooter>
              <Button variant="secondary" onClick={() => copy(secret)}>
                Copy secret
              </Button>
              <Button onClick={onClose}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} noValidate>
            <DialogHeader>
              <DialogTitle>{webhook ? 'Edit webhook' : 'Add a webhook'}</DialogTitle>
              <DialogDescription>
                Workhuddle sends a signed request to this address when something happens.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              {error && <Alert variant="error">{error.message}</Alert>}
              <TextField
                label="Name"
                value={name}
                maxLength={80}
                error={fieldError('name')}
                onChange={(e) => setName(e.target.value)}
              />
              <TextField
                label="Address"
                type="url"
                value={url}
                maxLength={2000}
                hint="Starts with https://"
                error={fieldError('url') ?? urlProblem(url)}
                onChange={(e) => setUrl(e.target.value)}
              />
              <fieldset className="space-y-2">
                <legend className="mb-2 text-[13px] font-semibold">Send these events</legend>
                {WEBHOOK_EVENTS.map((event) => (
                  <label key={event} className="flex items-center gap-2.5 text-[13px]">
                    <Checkbox
                      checked={events.includes(event)}
                      onCheckedChange={(on) =>
                        setEvents((all) =>
                          on === true ? [...all, event] : all.filter((e) => e !== event),
                        )
                      }
                    />
                    {EVENT_LABELS[event]}
                  </label>
                ))}
              </fieldset>
              {!webhook && (
                <div className="space-y-1.5">
                  <Label htmlFor="webhook-project">Project</Label>
                  <SelectField
                    id="webhook-project"
                    value={projectId}
                    onValueChange={setProjectId}
                    options={[
                      { value: '', label: 'Every project you can see' },
                      ...(projects.data?.items ?? []).map((p) => ({
                        value: p.id,
                        label: `${p.key} ${p.name}`,
                      })),
                    ]}
                  />
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                loading={save.isPending}
                disabled={!name.trim() || !url.trim() || !!urlProblem(url) || events.length === 0}
              >
                {webhook ? 'Save' : 'Add webhook'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
