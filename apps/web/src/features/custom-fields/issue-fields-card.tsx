'use client';

import { useMutation } from '@tanstack/react-query';
import type { IssueDetailDto } from '@work/shared';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { BentoCard } from '@/components/layout/bento';
import { Button } from '@/components/ui/button';
import { issuesApi } from '@/features/issues/api';
import { useIssueCache } from '@/features/issues/hooks';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { useCustomFields } from './hooks';
import {
  FieldInput,
  draftOf,
  isEmptyDraft,
  sameDraft,
  valueOf,
  type FieldDraft,
} from './field-input';
import { FieldValue } from './field-value';

/** The custom fields of one issue: read-only for viewers, editable with one Save for editors. */
export function IssueFieldsCard({ issue }: { issue: IssueDetailDto }) {
  const { organization } = useOrg();
  const cache = useIssueCache(organization.id);
  const { fields } = useCustomFields(organization.id, issue.project.id);
  const edit = issue.access.canEdit;

  const initial = useMemo(() => {
    const out: Record<string, FieldDraft> = {};
    for (const f of fields) out[f.id] = draftOf(f, issue.customValues[f.id]);
    return out;
  }, [fields, issue.customValues]);

  const [drafts, setDrafts] = useState<Record<string, FieldDraft>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const current = (id: string) => (id in drafts ? drafts[id]! : initial[id]!);
  const changed = fields.filter((f) => f.id in drafts && !sameDraft(drafts[f.id]!, initial[f.id]!));

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {};
      for (const f of changed) body[f.id] = valueOf(f, drafts[f.id]!);
      return issuesApi.update(organization.id, issue.id, { customFields: body } as never);
    },
    onSuccess: (updated) => {
      cache.set(updated);
      setDrafts({});
      setErrors({});
      toast.success('Fields saved');
    },
    onError: (err) => {
      const next: Record<string, string> = {};
      if (err instanceof ApiError && err.fieldErrors) {
        for (const [k, v] of Object.entries(err.fieldErrors)) {
          if (k.startsWith('customFields.')) next[k.slice('customFields.'.length)] = v[0] ?? '';
        }
      }
      setErrors(next);
      toast.error(err instanceof ApiError ? err.message : 'Could not save the fields');
    },
  });

  if (fields.length === 0) return null;
  // Viewers only see fields that hold something.
  const shown = edit ? fields : fields.filter((f) => issue.customValues[f.id]);
  if (shown.length === 0) return null;

  function trySave() {
    const missing: Record<string, string> = {};
    for (const f of changed) {
      if (f.required && isEmptyDraft(drafts[f.id]!)) missing[f.id] = `${f.name} is required`;
    }
    setErrors(missing);
    if (Object.keys(missing).length === 0) save.mutate();
  }

  return (
    <BentoCard
      span={12}
      title="Fields"
      action={
        edit &&
        changed.length > 0 && (
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setDrafts({});
                setErrors({});
              }}
            >
              Discard
            </Button>
            <Button size="sm" onClick={trySave} disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save fields'}
            </Button>
          </div>
        )
      }
    >
      {edit ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {shown.map((f) => (
            <FieldInput
              key={f.id}
              field={f}
              value={current(f.id)}
              error={errors[f.id]}
              onChange={(v) => setDrafts((d) => ({ ...d, [f.id]: v }))}
            />
          ))}
        </div>
      ) : (
        <dl className="grid gap-3 sm:grid-cols-2">
          {shown.map((f) => (
            <div key={f.id}>
              <dt className="text-[13px] text-muted-foreground">{f.name}</dt>
              <dd className="text-[13px] font-semibold">
                <FieldValue type={f.type} stored={issue.customValues[f.id]} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </BentoCard>
  );
}
