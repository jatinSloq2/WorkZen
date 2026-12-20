'use client';

import { MAX_PROJECT_TEMPLATE_ISSUE_TEMPLATES } from '@work/shared';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useOrg } from '@/features/organizations/org-context';
import { templatesApi } from '@/features/templates/api';
import { templatesKey } from '@/features/templates/hooks';

/**
 * Chooses the issue templates a new project starts with, and their order. Only templates for
 * every project are offered: a new project is in no template's list of projects yet.
 */
export function IssueTemplatePicker({
  value,
  onChange,
  error,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  error?: string;
}) {
  const { organization } = useOrg();
  const list = useQuery({
    queryKey: [...templatesKey(organization.id), 'for-project-template'],
    queryFn: () => templatesApi.list(organization.id),
    staleTime: 15_000,
  });
  const all = (list.data ?? []).filter((t) => t.scope === 'organization');
  const byId = new Map(all.map((t) => [t.id, t]));
  const chosen = value.map((id) => byId.get(id)).filter((t) => t !== undefined);
  const rest = all.filter((t) => !value.includes(t.id));
  const full = value.length >= MAX_PROJECT_TEMPLATE_ISSUE_TEMPLATES;

  function move(index: number, by: -1 | 1) {
    const next = [...value];
    const target = index + by;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target]!, next[index]!];
    onChange(next);
  }

  return (
    <fieldset className="space-y-2">
      <legend className="text-[13px] font-semibold">Starter work (optional)</legend>
      <p className="text-[13px] text-muted-foreground">
        Issue templates whose issues are created in every new project, in this order. Up to{' '}
        {MAX_PROJECT_TEMPLATE_ISSUE_TEMPLATES}.
      </p>
      {list.isPending && <p className="text-[13px] text-muted-foreground">Loading issue templates…</p>}
      {list.isError && (
        <p className="text-[13px] text-danger" role="alert">
          Issue templates could not be loaded.
        </p>
      )}
      {list.isSuccess && all.length === 0 && (
        <p className="text-[13px] text-muted-foreground">
          There are no issue templates for every project yet.
        </p>
      )}
      {chosen.length > 0 && (
        <ol className="space-y-1" aria-label="Chosen starter issue templates">
          {chosen.map((t, i) => (
            <li key={t.id} className="flex items-center gap-2 rounded-md border border-divider px-2 py-1">
              <span className="min-w-0 flex-1 truncate text-[13px]">
                {i + 1}. {t.name}
              </span>
              <button
                type="button"
                className="rounded p-1 hover:bg-muted disabled:opacity-40"
                aria-label={`Move ${t.name} up`}
                disabled={i === 0}
                onClick={() => move(i, -1)}
              >
                <ArrowUp className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                className="rounded p-1 hover:bg-muted disabled:opacity-40"
                aria-label={`Move ${t.name} down`}
                disabled={i === chosen.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                className="rounded px-2 py-1 text-[13px] hover:bg-muted"
                onClick={() => onChange(value.filter((id) => id !== t.id))}
              >
                Remove
              </button>
            </li>
          ))}
        </ol>
      )}
      {rest.length > 0 && (
        <ul className="space-y-1" aria-label="Available issue templates">
          {rest.map((t) => (
            <li key={t.id}>
              <label className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={false}
                  disabled={full}
                  onChange={() => onChange([...value, t.id])}
                />
                {t.name}{' '}
                <span className="text-muted-foreground">
                  ({t.issueCount === 1 ? '1 issue' : `${t.issueCount} issues`})
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="text-[13px] text-danger" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
