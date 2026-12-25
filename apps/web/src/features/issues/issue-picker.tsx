'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useOrg } from '@/features/organizations/org-context';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { cn } from '@/lib/utils';
import { issuesApi } from './api';
import {
  moveHighlight,
  offered,
  pickerQuery,
  typedKey,
  type PickedIssue,
} from './issue-picker-model';

/**
 * Search for an issue and choose it. It uses the issue list's own search (title or key), so the
 * results follow the same visibility rules as every other issue read: an issue in a private project
 * the person cannot open is never offered. Typing a whole key and pressing Enter opens that issue
 * directly, and an old key from an issue that was moved still works.
 *
 * Keyboard: type to search, Arrow Down and Arrow Up to move, Enter to choose, Escape to close.
 * A screen reader hears the input as a combobox with a list, and a live line says when it is
 * searching, when nothing matches and when the search failed.
 */
export function IssuePicker({
  label,
  onSelect,
  excludeIds = [],
  projectId,
  id,
  hint,
  error,
  disabled,
}: {
  label: string;
  onSelect: (issue: PickedIssue) => void;
  /** Issues that are already chosen, or that make no sense here (an issue cannot block itself). */
  excludeIds?: readonly string[];
  projectId?: string;
  id?: string;
  hint?: string;
  error?: string;
  disabled?: boolean;
}) {
  const { organization } = useOrg();
  const reactId = useId();
  const inputId = id ?? `${reactId}-input`;
  const listId = `${reactId}-list`;
  const statusId = `${reactId}-status`;
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [problem, setProblem] = useState<string>();
  const [resolving, setResolving] = useState(false);
  const q = useDebouncedValue(text.trim(), 250);

  const search = useQuery({
    queryKey: ['issue-picker', organization.id, q, projectId ?? null],
    queryFn: async () =>
      (await issuesApi.list(organization.id, pickerQuery(q, projectId))).items.map(
        (i): PickedIssue => ({ id: i.id, key: i.key, title: i.title }),
      ),
    enabled: q.length > 0 && !disabled,
    retry: false,
    staleTime: 10_000,
  });
  const results = offered(search.data ?? [], excludeIds);
  // The list shown matches what was typed; while the debounce catches up it counts as searching.
  const settling = text.trim() !== q;
  const searching = q.length > 0 && (settling || search.isFetching);

  useEffect(() => setActive(-1), [q]);

  function choose(issue: PickedIssue) {
    if (excludeIds.includes(issue.id)) {
      setProblem(`${issue.key} is already chosen`);
      return;
    }
    setProblem(undefined);
    setText('');
    setOpen(false);
    setActive(-1);
    onSelect(issue);
  }

  /** Enter with a whole key and nothing highlighted: open it by key (old keys resolve too). */
  async function chooseTypedKey(key: string) {
    setResolving(true);
    setProblem(undefined);
    try {
      const issue = await issuesApi.get(organization.id, key);
      choose({ id: issue.id, key: issue.key, title: issue.title });
    } catch {
      setProblem(`No issue ${key.toUpperCase()} that you can open`);
    } finally {
      setResolving(false);
    }
  }

  const showList = open && q.length > 0 && !disabled;
  const statusText = problem
    ? problem
    : q.length === 0
      ? ''
      : search.isError
        ? 'Could not search the issues.'
        : searching
          ? 'Searching…'
          : results.length === 0
            ? 'No issue matches.'
            : `${results.length} ${results.length === 1 ? 'issue' : 'issues'} found.`;

  return (
    <div className="space-y-1.5">
      <Label htmlFor={inputId}>{label}</Label>
      <div className="relative">
        <Input
          id={inputId}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-describedby={statusId}
          aria-invalid={error || problem ? true : undefined}
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          disabled={disabled || resolving}
          placeholder="Search by title or key, for example WEB-12"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setProblem(undefined);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setOpen(true);
              setActive((cur) => moveHighlight(cur, e.key as 'ArrowDown' | 'ArrowUp', results.length));
            } else if (e.key === 'Escape') {
              if (open) {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
              }
            } else if (e.key === 'Enter') {
              // Never submit the surrounding form from here.
              e.preventDefault();
              const picked = active >= 0 ? results[active] : undefined;
              const key = typedKey(text);
              if (picked) choose(picked);
              else if (key) void chooseTypedKey(key);
              else if (results.length === 1) choose(results[0]!);
            }
          }}
        />
        {showList && results.length > 0 && (
          <ul
            id={listId}
            role="listbox"
            aria-label={`${label} suggestions`}
            // onMouseDown keeps the focus in the input, so the choice is made before the blur.
            onMouseDown={(e) => e.preventDefault()}
            className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-card border border-border bg-elevated p-1 shadow-lg"
          >
            {results.map((r, i) => (
              <li
                key={r.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onClick={() => choose(r)}
                className={cn(
                  'flex min-h-9 cursor-pointer items-baseline gap-2 rounded-button px-2.5 py-1.5 text-[13px]',
                  i === active ? 'bg-hover' : 'hover:bg-hover',
                )}
              >
                <span className="font-mono font-semibold">{r.key}</span>
                <span className="truncate text-muted-foreground">{r.title}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p
        id={statusId}
        role="status"
        aria-live="polite"
        className={cn('text-[13px]', problem || search.isError ? 'text-danger' : 'text-muted-foreground')}
      >
        {statusText || hint}
        {search.isError && (
          <>
            {' '}
            <Button variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline font-semibold" onClick={() => void search.refetch()}>
              Try again
            </Button>
          </>
        )}
      </p>
      {error && (
        <p className="text-[13px] text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
