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
import { apiKeysApi, apiKeysKey, type ApiScope } from './api';
import { EXPIRY_OPTIONS, expiryFromDays, SCOPE_LABELS, scopesFor } from './model';

/**
 * Two steps: the form, then the new key. The key lives only in this component's state, so closing
 * the dialog forgets it. Mount it only while it is open.
 */
export function CreateKeyDialog({ onClose }: { onClose: () => void }) {
  const { organization, can } = useOrg();
  const queryClient = useQueryClient();
  const offered = scopesFor(can('integrations.manage'));
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<ApiScope[]>(['issues:read', 'projects:read']);
  const [projectId, setProjectId] = useState('');
  const [days, setDays] = useState('90');
  const [secret, setSecret] = useState<string>();

  const projects = useQuery({
    queryKey: ['api-keys', 'projects', organization.id],
    queryFn: () => projectsApi.list(organization.id, { pageSize: 100 }),
  });

  const create = useMutation({
    mutationFn: () =>
      apiKeysApi.create(organization.id, {
        name: name.trim(),
        scopes,
        projectId: projectId || null,
        expiresAt: expiryFromDays(days),
      }),
    // The answer holds the key, so it must not stay in the mutation cache.
    gcTime: 0,
    onSuccess: (result) => {
      setSecret(result.key);
      void queryClient.invalidateQueries({ queryKey: apiKeysKey(organization.id) });
    },
  });

  const error = create.error;
  const fieldError = (field: string) =>
    error instanceof ApiError ? error.fieldErrors?.[field]?.[0] : undefined;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!create.isPending) create.mutate();
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success('Key copied');
    } catch {
      toast.error('Could not copy. Select the key and copy it yourself.');
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        hideClose={Boolean(secret)}
        // A stray click or Escape must not lose a key that cannot be shown again.
        onInteractOutside={(e) => secret && e.preventDefault()}
        onEscapeKeyDown={(e) => secret && e.preventDefault()}
      >
        {secret ? (
          <>
            <DialogHeader>
              <DialogTitle>Copy your key now</DialogTitle>
              <DialogDescription>
                This is the only time it is shown. If you lose it, revoke it and create another.
              </DialogDescription>
            </DialogHeader>
            <Input
              aria-label="New API key"
              readOnly
              value={secret}
              className="font-mono"
              onFocus={(e) => e.currentTarget.select()}
            />
            <DialogFooter>
              <Button variant="secondary" onClick={() => copy(secret)}>
                Copy key
              </Button>
              <Button onClick={onClose}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} noValidate>
            <DialogHeader>
              <DialogTitle>Create an API key</DialogTitle>
              <DialogDescription>
                The key acts as you and never sees more than you can.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              {error && <Alert variant="error">{error.message}</Alert>}
              <TextField
                label="Name"
                value={name}
                maxLength={80}
                hint="Say where the key is used, such as “Nightly export”."
                error={fieldError('name')}
                onChange={(e) => setName(e.target.value)}
              />
              <fieldset className="space-y-2">
                <legend className="mb-2 text-[13px] font-semibold">What the key can do</legend>
                {offered.map((scope) => (
                  <label key={scope} className="flex items-center gap-2.5 text-[13px]">
                    <Checkbox
                      checked={scopes.includes(scope)}
                      onCheckedChange={(on) =>
                        setScopes((all) =>
                          on === true ? [...all, scope] : all.filter((s) => s !== scope),
                        )
                      }
                    />
                    {SCOPE_LABELS[scope]}
                  </label>
                ))}
              </fieldset>
              <div className="space-y-1.5">
                <Label htmlFor="api-key-project">Project</Label>
                <SelectField
                  id="api-key-project"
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
                {projects.isError && (
                  <p className="text-[13px] text-danger">Projects could not be loaded.</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="api-key-expiry">Expires</Label>
                <SelectField
                  id="api-key-expiry"
                  value={days}
                  onValueChange={setDays}
                  options={EXPIRY_OPTIONS}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                loading={create.isPending}
                disabled={!name.trim() || scopes.length === 0}
              >
                Create key
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
