'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { LABEL_COLORS } from '@work/shared';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { labelsApi } from './api';
import { useIssueCache } from './hooks';

const LABELS_KEY = (orgId: string) => ['labels', orgId] as const;

function Swatches({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Colour">
      {LABEL_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value.toUpperCase() === c}
          aria-label={c}
          onClick={() => onChange(c)}
          className="size-6 rounded-full border-2 border-border data-[on=true]:border-foreground"
          data-on={value.toUpperCase() === c}
          style={{ backgroundColor: c }}
        />
      ))}
    </div>
  );
}

/** Create, rename, recolour and delete the workspace's labels. Deleting removes it from every issue. */
export function LabelsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { organization } = useOrg();
  const cache = useIssueCache(organization.id);
  const labels = useQuery({
    queryKey: LABELS_KEY(organization.id),
    queryFn: () => labelsApi.list(organization.id),
    enabled: open,
  });
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(LABEL_COLORS[0]);
  const [error, setError] = useState<string>();
  const [confirming, setConfirming] = useState<string | null>(null);

  const done = () => {
    void labels.refetch();
    void cache.invalidateMeta();
    cache.refresh();
    setEditing(null);
    setName('');
    setError(undefined);
  };
  const fail = (err: unknown) =>
    setError(
      err instanceof ApiError
        ? (err.fieldErrors?.name?.[0] ?? err.message)
        : 'Something went wrong',
    );

  const save = useMutation({
    mutationFn: () =>
      editing
        ? labelsApi.update(organization.id, editing, { name, color })
        : labelsApi.create(organization.id, { name, color }),
    onSuccess: () => {
      toast.success(editing ? 'Label saved' : 'Label created');
      done();
    },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: (id: string) => labelsApi.remove(organization.id, id),
    onSuccess: () => {
      setConfirming(null);
      done();
    },
    onError: fail,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Labels</DialogTitle>
          <DialogDescription>Shared by every project in {organization.name}.</DialogDescription>
        </DialogHeader>
        <ul className="divide-y divide-divider">
          {labels.data?.map((l) => (
            <li key={l.id} className="flex items-center gap-3 py-2 text-[13px]">
              <span
                className="size-3 shrink-0 rounded-full border border-border-strong"
                style={{ backgroundColor: l.color }}
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate font-semibold">{l.name}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {l.issueCount} {l.issueCount === 1 ? 'issue' : 'issues'}
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditing(l.id);
                  setName(l.name);
                  setColor(l.color);
                  setError(undefined);
                }}
              >
                Edit
              </Button>
              {confirming === l.id ? (
                <Button
                  size="sm"
                  variant="destructive"
                  loading={remove.isPending}
                  onClick={() => remove.mutate(l.id)}
                >
                  Confirm
                </Button>
              ) : (
                <Button
                  size="icon-sm"
                  variant="destructive-ghost"
                  aria-label={`Delete ${l.name}`}
                  onClick={() => setConfirming(l.id)}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              )}
            </li>
          ))}
          {labels.data?.length === 0 && (
            <li className="py-3 text-[13px] text-muted-foreground">No labels yet.</li>
          )}
        </ul>
        <form
          className="space-y-3 border-t border-divider pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <TextField
            label={editing ? 'Rename label' : 'New label'}
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={error}
          />
          <Swatches value={color} onChange={setColor} />
          <div className="flex gap-2">
            <Button type="submit" loading={save.isPending} disabled={!name.trim()}>
              {editing ? 'Save label' : 'Add label'}
            </Button>
            {editing && (
              <Button variant="ghost" onClick={() => (setEditing(null), setName(''))}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
