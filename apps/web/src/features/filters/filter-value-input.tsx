'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { useState } from 'react';
import {
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  STATUS_CATEGORIES,
  customFieldIdOf,
  type CustomFieldDto,
  type FilterCondition,
  type FilterFieldSpec,
  type FilterValueKind,
} from '@work/shared';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SearchInput } from '@/components/ui/search-input';
import { SelectField } from '@/components/ui/select';
import { useIssueMeta } from '@/features/issues/hooks';
import { useOrg } from '@/features/organizations/org-context';
import { projectsApi } from '@/features/projects/api';
import { MemberPicker } from '@/features/teams/member-picker';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { searchApi } from '@/features/search/api';
import { CATEGORY_LABELS } from './filter-model';
import type { FilterLookup } from './use-filter-lookup';

type Choice = { value: string; label: string };

/** Chips for the chosen values, each removable by keyboard or mouse. */
function Chosen({ values, label, onRemove }: { values: Choice[]; label: string; onRemove: (v: string) => void }) {
  if (values.length === 0) return null;
  return (
    <ul aria-label={label} className="flex flex-wrap gap-1.5">
      {values.map((v) => (
        <li key={v.value}>
          <button
            type="button"
            onClick={() => onRemove(v.value)}
            aria-label={`Remove ${v.label}`}
            className="inline-flex items-center gap-1 rounded-full border border-border-strong bg-elevated px-2 py-0.5 text-xs font-semibold hover:bg-hover"
          >
            {v.label}
            <X className="size-3" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Pick several from a short list, with a filter box. Used for statuses, labels, options and so on. */
function MultiChoice({
  label,
  options,
  value,
  onChange,
  loading,
  extra,
}: {
  label: string;
  options: Choice[];
  value: string[];
  onChange: (next: string[]) => void;
  loading?: boolean;
  /** Choices that are not in the list, such as "Me". */
  extra?: Choice[];
}) {
  const [search, setSearch] = useState('');
  const all = [...(extra ?? []), ...options];
  const shown = all.filter((o) => o.label.toLowerCase().includes(search.trim().toLowerCase()));
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <div className="space-y-1.5">
      <Popover>
        <PopoverTrigger asChild>
          <Button type="button" variant="secondary" size="sm">
            {value.length === 0 ? `Choose ${label}` : `${value.length} chosen`}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 space-y-2 p-2">
          <SearchInput label={`Filter ${label}`} placeholder="Filter" value={search} onChange={setSearch} />
          <ul aria-label={label} className="max-h-56 space-y-0.5 overflow-y-auto">
            {loading && <li className="p-2 text-[13px] text-muted-foreground">Loading…</li>}
            {!loading && shown.length === 0 && (
              <li className="p-2 text-[13px] text-muted-foreground">Nothing matches.</li>
            )}
            {shown.map((o) => (
              <li key={o.value}>
                <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-[13px] hover:bg-hover">
                  <input
                    type="checkbox"
                    className="size-4 rounded border-border"
                    checked={value.includes(o.value)}
                    onChange={() => toggle(o.value)}
                  />
                  {o.label}
                </label>
              </li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>
      <Chosen
        label={`Chosen ${label}`}
        values={value.map((v) => all.find((o) => o.value === v) ?? { value: v, label: v })}
        onRemove={toggle}
      />
    </div>
  );
}

/** People: search the members and add them one by one. "Me" always means the person looking. */
function PeopleValue({
  value,
  onChange,
  lookup,
  field,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  lookup: FilterLookup;
  field: string;
}) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={value.includes('me') ? 'secondary' : 'ghost'}
          aria-pressed={value.includes('me')}
          onClick={() => onChange(value.includes('me') ? value.filter((v) => v !== 'me') : [...value, 'me'])}
        >
          Me
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
          {adding ? 'Done' : 'Add a person'}
        </Button>
      </div>
      {adding && (
        <MemberPicker
          label="Search people"
          value={null}
          excludeIds={value}
          onChange={(m) => {
            queryClient.setQueryData(['filter-name', 'member', organization.id, m.id], m.name);
            onChange([...value, m.id]);
          }}
        />
      )}
      <Chosen
        label="Chosen people"
        values={value.map((v) => ({ value: v, label: v === 'me' ? 'Me' : lookup.name(field, v) }))}
        onRemove={(v) => onChange(value.filter((x) => x !== v))}
      />
    </div>
  );
}

/** Issues (for a parent or an epic): search by key or words and add them. */
function IssuesValue({
  value,
  onChange,
  lookup,
  field,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  lookup: FilterLookup;
  field: string;
}) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const q = useDebouncedValue(text.trim(), 250);
  const results = useQuery({
    queryKey: ['filter-pick', 'issues', organization.id, q],
    queryFn: () => searchApi.search(organization.id, { q, kind: 'issues', pageSize: 8 }),
    enabled: q.length > 0,
  });
  const items = (results.data?.issues?.items ?? []).filter((i) => !value.includes(i.id));
  return (
    <div className="space-y-1.5">
      <SearchInput label="Search issues" placeholder="Key or words" value={text} onChange={setText} />
      {q.length > 0 && (
        <ul aria-label="Issues" className="max-h-40 divide-y divide-divider overflow-y-auto rounded-input border border-border">
          {results.isPending && <li className="p-2 text-[13px] text-muted-foreground">Searching…</li>}
          {results.isError && <li className="p-2 text-[13px] text-danger">Couldn’t search.</li>}
          {results.data && items.length === 0 && <li className="p-2 text-[13px] text-muted-foreground">No issues found.</li>}
          {items.map((i) => (
            <li key={i.id}>
              <button
                type="button"
                className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-[13px] hover:bg-hover"
                onClick={() => {
                  queryClient.setQueryData(['filter-name', 'issue', organization.id, i.id], i.key);
                  onChange([...value, i.id]);
                  setText('');
                }}
              >
                <Check className="size-3.5 opacity-0" aria-hidden />
                <span className="font-mono font-semibold">{i.key}</span>
                <span className="truncate">{i.title.map((p) => p.text).join('')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Chosen
        label="Chosen issues"
        values={value.map((v) => ({ value: v, label: lookup.name(field, v) }))}
        onRemove={(v) => onChange(value.filter((x) => x !== v))}
      />
    </div>
  );
}

const asStrings = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : []);
const asRange = (v: unknown) => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});

/**
 * The value input for one condition: chosen by the operator's kind of value, and by the field for
 * the choices on offer. A required, readable control for every kind the whitelist allows.
 */
export function FilterValueInput({
  field,
  condition,
  kind,
  onChange,
  lookup,
  invalid,
}: {
  field: FilterFieldSpec;
  condition: FilterCondition;
  kind: FilterValueKind;
  onChange: (value: unknown) => void;
  lookup: FilterLookup;
  invalid?: boolean;
}) {
  const { organization } = useOrg();
  const meta = useIssueMeta(organization.id);
  const projects = useQuery({
    queryKey: ['filter-name', 'projects', organization.id],
    queryFn: () => projectsApi.list(organization.id, { pageSize: 100 }),
    enabled: field.picker === 'project',
    staleTime: 60_000,
  });
  const v = condition.value;
  const customDef: CustomFieldDto | undefined = (() => {
    const id = customFieldIdOf(condition.field);
    return id ? lookup.customFields.find((f) => f.id === id) : undefined;
  })();

  if (kind === 'none') return null;

  if (kind === 'people') {
    return <PeopleValue value={asStrings(v)} onChange={onChange} lookup={lookup} field={condition.field} />;
  }
  if (kind === 'categories') {
    return (
      <MultiChoice
        label="categories"
        options={STATUS_CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c] ?? c }))}
        value={asStrings(v)}
        onChange={onChange}
      />
    );
  }
  if (kind === 'priorities') {
    return (
      <MultiChoice
        label="priorities"
        options={ISSUE_PRIORITIES.map((p) => ({ value: p, label: ISSUE_PRIORITY_LABELS[p] }))}
        value={asStrings(v)}
        onChange={onChange}
      />
    );
  }
  if (kind === 'ids') {
    if (field.picker === 'issue') {
      return <IssuesValue value={asStrings(v)} onChange={onChange} lookup={lookup} field={condition.field} />;
    }
    const options: Choice[] =
      field.picker === 'status'
        ? (meta.data?.statuses ?? []).map((s) => ({ value: s.id, label: s.name }))
        : field.picker === 'type'
          ? (meta.data?.types ?? []).map((t) => ({ value: t.id, label: t.name }))
          : field.picker === 'label'
            ? (meta.data?.labels ?? []).map((l) => ({ value: l.id, label: l.name }))
            : field.picker === 'project'
              ? (projects.data?.items ?? []).map((p) => ({ value: p.id, label: `${p.key} · ${p.name}` }))
              : (customDef?.options ?? []).map((o) => ({ value: o.id, label: o.label }));
    return (
      <MultiChoice
        label={field.label.toLowerCase()}
        options={options}
        value={asStrings(v)}
        onChange={onChange}
        loading={meta.isLoading || projects.isLoading}
      />
    );
  }
  if (kind === 'date') {
    return <DatePicker value={typeof v === 'string' ? v : ''} onChange={onChange} invalid={invalid} placeholder="Pick a date" />;
  }
  if (kind === 'dateRange') {
    const r = asRange(v);
    return (
      <div className="flex flex-wrap items-center gap-2">
        <DatePicker value={String(r.from ?? '')} onChange={(from) => onChange({ ...r, from })} invalid={invalid} placeholder="From" />
        <span className="text-[13px] text-muted-foreground">to</span>
        <DatePicker value={String(r.to ?? '')} onChange={(to) => onChange({ ...r, to })} invalid={invalid} placeholder="To" />
      </div>
    );
  }
  if (kind === 'days') {
    return (
      <Input
        type="number"
        inputMode="numeric"
        min={1}
        max={3650}
        aria-label="Number of days"
        className="w-24"
        value={typeof v === 'number' ? String(v) : ''}
        onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
        aria-invalid={invalid ? true : undefined}
      />
    );
  }
  if (kind === 'text') {
    return (
      <Input
        aria-label="Text to look for"
        maxLength={100}
        className="min-w-48"
        value={typeof v === 'string' ? v : ''}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={invalid ? true : undefined}
      />
    );
  }
  if (kind === 'numberRange') {
    const r = asRange(v);
    const set = (key: 'min' | 'max') => (e: React.ChangeEvent<HTMLInputElement>) => {
      const next = { ...r };
      if (e.target.value === '') delete next[key];
      else next[key] = Number(e.target.value);
      onChange(next);
    };
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Input type="number" aria-label="Minimum" placeholder="Min" className="w-24" value={r.min === undefined ? '' : String(r.min)} onChange={set('min')} aria-invalid={invalid ? true : undefined} />
        <span className="text-[13px] text-muted-foreground">to</span>
        <Input type="number" aria-label="Maximum" placeholder="Max" className="w-24" value={r.max === undefined ? '' : String(r.max)} onChange={set('max')} aria-invalid={invalid ? true : undefined} />
      </div>
    );
  }
  // bool
  return (
    <SelectField
      aria-label="Value"
      className="w-28"
      value={v === false ? 'no' : 'yes'}
      onValueChange={(x) => onChange(x === 'yes')}
      options={[
        { value: 'yes', label: 'Yes' },
        { value: 'no', label: 'No' },
      ]}
    />
  );
}
