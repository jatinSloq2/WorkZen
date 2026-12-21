'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  type IssueSummaryDto,
} from '@work/shared';
import { ListChecks, Plus } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { EmptyState } from '@/components/layout/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type Column, type SortState } from '@/components/ui/data-table';
import { Pagination } from '@/components/ui/pagination';
import { SearchInput } from '@/components/ui/search-input';
import { SelectField } from '@/components/ui/select';
import { Avatar } from '@/components/ui/avatar';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useUrlParams } from '@/features/filters/use-url-params';
import { formatDateOnly } from '@/lib/format';
import { useCustomFields } from '@/features/custom-fields/hooks';
import { FieldValue } from '@/features/custom-fields/field-value';
import {
  ColumnsPicker,
  FieldFilters,
  toQuery,
  useVisibleFieldColumns,
  type FieldFilter,
} from '@/features/custom-fields/list-controls';
import { issuesApi, type IssueQuery } from './api';
import {
  BlockedBadge,
  IssuePriority as PriorityLabel,
  IssueStatusBadge,
  LabelChip,
  TypeIcon,
} from './badges';
import { issuesKey, useIssueMeta } from './hooks';
import {
  cfToFilters,
  filtersToChanges,
  issueQueryOf,
  readListFilters,
  type ListFilters,
} from './list-url-state';
import { BulkBar } from './bulk-bar';
import { IssueFormDialog } from './issue-form-dialog';
import { LabelsDialog } from './labels-dialog';
import { IssueFilterControl, useIssueFilterParam } from '@/features/filters/issue-filter-control';

const PAGE_SIZE = 20;

/**
 * Issues as a filterable list. `fixed` pins part of the query: a project page pins the project,
 * My issues pins the assignee to the viewer.
 */
export function IssueList({
  fixed = {},
  showProject = true,
  canCreateIn,
  emptyHint,
}: {
  fixed?: Pick<IssueQuery, 'projectId' | 'assignee'>;
  showProject?: boolean;
  /** A project id to create issues in, or true to let the form choose. Omit to hide the button. */
  canCreateIn?: string | true;
  emptyHint?: string;
}) {
  const { organization, can } = useOrg();
  const meta = useIssueMeta(organization.id);
  const [creating, setCreating] = useState(false);
  const [page, setPage] = useState(1);
  // The search, "Open only" and the quick filters live in the URL (list-url-state.ts), so the
  // Export CSV button reads the same parameters. Only the text being typed stays here.
  const { params, update } = useUrlParams();
  const filters = useMemo(() => readListFilters(params), [params]);
  const setFilters = (patch: Partial<ListFilters>) => update(filtersToChanges(patch));
  const { category, priority, assignee, labelId, overdue, topLevel } = filters;
  const openOnly = filters.state === 'open';
  const setCategory = (v: string) => setFilters({ category: v });
  const setPriority = (v: string) => setFilters({ priority: v });
  const setAssignee = (v: string) => setFilters({ assignee: v });
  const setLabelId = (v: string) => setFilters({ labelId: v });
  const setOpenOnly = (f: (v: boolean) => boolean) => setFilters({ state: f(openOnly) ? 'open' : 'all' });
  const setOverdue = (f: (v: boolean) => boolean) => setFilters({ overdue: f(overdue) });
  const setTopLevel = (f: (v: boolean) => boolean) => setFilters({ topLevel: f(topLevel) });
  const [search, setSearch] = useState(filters.q);
  const [managingLabels, setManagingLabels] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [sort, setSort] = useState<SortState>({ key: 'updated', order: 'desc' });
  const q = useDebouncedValue(search.trim());
  const { fields: customFields } = useCustomFields(organization.id, fixed.projectId);
  const chipTexts = useRef(new Map<string, string>());
  const fieldFilters: FieldFilter[] = useMemo(
    () => cfToFilters(filters.cf, customFields, chipTexts.current),
    [filters.cf, customFields],
  );
  const [shownFieldIds, setShownFieldIds] = useVisibleFieldColumns(organization.id);
  const advancedFilter = useIssueFilterParam();

  // Written to the URL once typing pauses, so the list and the export follow the search box.
  useEffect(() => {
    if (q !== filters.q) update(filtersToChanges({ q }));
  }, [q, filters.q, update]);

  const query: IssueQuery = {
    page,
    pageSize: PAGE_SIZE,
    // The same function the Export CSV button uses, so the file is the list on screen.
    ...issueQueryOf(filters, fixed, advancedFilter.json),
    sort: sort.key as IssueQuery['sort'],
    order: sort.order,
  };
  const issues = useQuery({
    queryKey: [...issuesKey(organization.id), query],
    queryFn: () => issuesApi.list(organization.id, query),
    placeholderData: keepPreviousData,
  });
  const filtered = Boolean(
    filters.q ||
    category ||
    priority ||
    assignee ||
    overdue ||
    labelId ||
    topLevel ||
    !openOnly ||
    fieldFilters.length > 0,
  );
  const reset = () => setPage(1);
  const href = (i: IssueSummaryDto) => workspacePath(organization.slug, `/issues/${i.key}`);

  const pageRows = issues.data?.items ?? [];
  const canBulk = can('issues.bulk');
  const allOnPage = pageRows.length > 0 && pageRows.every((i) => selected.includes(i.id));
  const toggle = (id: string) =>
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const columns: Column<IssueSummaryDto>[] = [
    ...(canBulk
      ? [
          {
            key: 'select',
            header: (
              <input
                type="checkbox"
                aria-label="Select all issues on this page"
                className="size-4 rounded border-border"
                checked={allOnPage}
                onChange={(e) =>
                  setSelected((cur) =>
                    e.target.checked
                      ? [...new Set([...cur, ...pageRows.map((i) => i.id)])]
                      : cur.filter((id) => !pageRows.some((i) => i.id === id)),
                  )
                }
              />
            ),
            cell: (i: IssueSummaryDto) => (
              <input
                type="checkbox"
                aria-label={`Select ${i.key}`}
                className="size-4 rounded border-border"
                checked={selected.includes(i.id)}
                onChange={() => toggle(i.id)}
              />
            ),
          } satisfies Column<IssueSummaryDto>,
        ]
      : []),
    {
      key: 'title',
      header: 'Issue',
      sortKey: 'title',
      cell: (i) => (
        <div className="flex min-w-0 items-start gap-2.5">
          <TypeIcon type={i.type} className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <Link href={href(i)} className="block truncate font-semibold hover:underline">
              {i.title}
            </Link>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span className="font-mono font-semibold">{i.key}</span>
              {i.blocked && <BlockedBadge />}
              {showProject && <span className="max-sm:hidden">· {i.project.name}</span>}
              {i.subtaskCount > 0 && (
                <span className="tabular-nums">
                  · {i.subtasksDone}/{i.subtaskCount} done
                </span>
              )}
              {i.labels.slice(0, 2).map((l) => (
                <LabelChip key={l.id} label={l} />
              ))}
            </div>
          </div>
        </div>
      ),
    },
    { key: 'status', header: 'Status', cell: (i) => <IssueStatusBadge status={i.status} /> },
    {
      key: 'priority',
      header: 'Priority',
      sortKey: 'priority',
      hideBelow: 'md',
      cell: (i) => <PriorityLabel priority={i.priority} />,
    },
    {
      key: 'assignee',
      header: 'Assignee',
      hideBelow: 'lg',
      cell: (i) =>
        i.assignee ? (
          <span className="flex items-center gap-2 text-[13px]">
            <Avatar name={i.assignee.name} size="sm" /> {i.assignee.name}
          </span>
        ) : (
          <span className="text-[13px] text-muted-foreground">Unassigned</span>
        ),
    },
    {
      key: 'due',
      header: 'Due',
      sortKey: 'due',
      hideBelow: 'sm',
      cell: (i) =>
        i.dueDate ? (
          <span className="flex flex-wrap items-center gap-1.5 text-[13px] tabular-nums">
            {formatDateOnly(i.dueDate)}
            {i.overdue && <Badge tone="danger">Overdue</Badge>}
          </span>
        ) : (
          <span className="text-[13px] text-muted-foreground">—</span>
        ),
    },
    ...customFields
      .filter((f) => shownFieldIds.includes(f.id))
      .map((f): Column<IssueSummaryDto> => ({
        key: `cf-${f.id}`,
        header: f.name,
        hideBelow: 'lg',
        cell: (i) => (
          <span className="text-[13px]">
            <FieldValue type={f.type} stored={i.customValues[f.id]} />
          </span>
        ),
      })),
  ];

  const createButton = canCreateIn && can('issues.create') && (
    <Button onClick={() => setCreating(true)}>
      <Plus className="size-4" aria-hidden /> New issue
    </Button>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput
          label="Search issues"
          placeholder="Search title or key"
          value={search}
          onChange={(v) => {
            setSearch(v);
            reset();
          }}
          className="w-full sm:w-64"
        />
        <SelectField
          aria-label="Filter by status"
          value={category}
          onValueChange={(v) => {
            setCategory(v);
            reset();
          }}
          className="w-full sm:w-40"
          options={[
            { value: '', label: 'Any status' },
            ...(meta.data?.statuses ?? []).map((s) => ({ value: s.category, label: s.name })),
          ]}
        />
        <SelectField
          aria-label="Filter by priority"
          value={priority}
          onValueChange={(v) => {
            setPriority(v);
            reset();
          }}
          className="w-full sm:w-40"
          options={[
            { value: '', label: 'Any priority' },
            ...ISSUE_PRIORITIES.map((p) => ({ value: p, label: ISSUE_PRIORITY_LABELS[p] })),
          ]}
        />
        {!fixed.assignee && (
          <SelectField
            aria-label="Filter by assignee"
            value={assignee}
            onValueChange={(v) => {
              setAssignee(v);
              reset();
            }}
            className="w-full sm:w-40"
            options={[
              { value: '', label: 'Anyone' },
              { value: 'me', label: 'Assigned to me' },
              { value: 'none', label: 'Unassigned' },
            ]}
          />
        )}
        <SelectField
          aria-label="Filter by label"
          value={labelId}
          onValueChange={(v) => {
            setLabelId(v);
            reset();
          }}
          className="w-full sm:w-40"
          options={[
            { value: '', label: 'Any label' },
            ...(meta.data?.labels ?? []).map((l) => ({ value: l.id, label: l.name })),
          ]}
        />
        <Button
          variant={topLevel ? 'primary' : 'secondary'}
          aria-pressed={topLevel}
          onClick={() => {
            setTopLevel((v) => !v);
            reset();
          }}
        >
          Hide subtasks
        </Button>
        <Button
          variant={openOnly ? 'primary' : 'secondary'}
          aria-pressed={openOnly}
          onClick={() => {
            setOpenOnly((v) => !v);
            reset();
          }}
        >
          Open only
        </Button>
        <Button
          variant={overdue ? 'primary' : 'secondary'}
          aria-pressed={overdue}
          onClick={() => {
            setOverdue((v) => !v);
            reset();
          }}
        >
          Overdue
        </Button>
        <FieldFilters
          fields={customFields}
          filters={fieldFilters}
          onChange={(next) => {
            const keys = toQuery(next) ?? [];
            keys.forEach((k, i) => chipTexts.current.set(k, next[i]!.text));
            setFilters({ cf: keys });
            reset();
          }}
        />
        <IssueFilterControl state={advancedFilter} onChange={reset} />
        <span className="ml-auto flex gap-3">
          <ColumnsPicker fields={customFields} value={shownFieldIds} onChange={setShownFieldIds} />
          {can('labels.manage') && (
            <Button variant="secondary" onClick={() => setManagingLabels(true)}>
              Manage labels
            </Button>
          )}
          {createButton}
        </span>
      </div>

      {canBulk && selected.length > 0 && <BulkBar ids={selected} onClear={() => setSelected([])} />}
      {issues.isError ? (
        <EmptyState
          title="We couldn’t load the issues"
          action={<Button onClick={() => issues.refetch()}>Try again</Button>}
        />
      ) : (
        <>
          <DataTable
            caption="Issues"
            columns={columns}
            rows={issues.data?.items ?? []}
            getRowId={(i) => i.id}
            loading={issues.isPending}
            sort={sort}
            onSortChange={(s) => {
              setSort(s);
              reset();
            }}
            empty={
              <EmptyState
                icon={ListChecks}
                title={filtered ? 'No issues match' : 'No issues yet'}
                description={
                  filtered
                    ? 'Try a different search or filter.'
                    : (emptyHint ?? 'Issues you create or are given will show here.')
                }
                action={!filtered ? createButton || undefined : undefined}
              />
            }
          />
          {issues.data && (
            <Pagination
              page={page}
              pageSize={PAGE_SIZE}
              total={issues.data.total}
              onPageChange={setPage}
            />
          )}
        </>
      )}

      {can('labels.manage') && (
        <LabelsDialog open={managingLabels} onOpenChange={setManagingLabels} />
      )}
      {canCreateIn && can('issues.create') && (
        <IssueFormDialog
          open={creating}
          onOpenChange={setCreating}
          projectId={canCreateIn === true ? undefined : canCreateIn}
        />
      )}
    </div>
  );
}
