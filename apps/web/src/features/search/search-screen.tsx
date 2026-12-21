'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CornerDownRight, FolderKanban, MessageSquare, Search as SearchIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  SEARCH_KINDS,
  SEARCH_KIND_LABELS,
  SEARCH_LIMITS,
  type SearchCommentHit,
  type SearchIssueHit,
  type SearchKind,
  type SearchPersonHit,
  type SearchProjectHit,
  type SearchResponse,
} from '@work/shared';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Pagination } from '@/components/ui/pagination';
import { SearchInput } from '@/components/ui/search-input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { ApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';
import { searchApi, searchKey } from './api';
import { Highlighted } from './highlight';
import { IssueFilterControl } from '@/features/filters/issue-filter-control';
import { useIssueFilterParam, useUrlParams } from '@/features/filters/use-url-params';

const isKind = (v: string | null): v is SearchKind => SEARCH_KINDS.includes(v as SearchKind);

function IssueRow({ hit, slug }: { hit: SearchIssueHit; slug: string }) {
  return (
    <li>
      <Link
        href={workspacePath(slug, `/issues/${hit.key}`)}
        className="block space-y-1 px-4 py-3 hover:bg-hover focus-visible:bg-hover"
      >
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="font-mono font-semibold">{hit.key}</span>
          <span className="min-w-0 font-semibold">
            <Highlighted parts={hit.title} />
          </span>
          {hit.exact && <Badge tone="accent">{hit.exact === 'key' ? 'Exact key' : 'Exact title'}</Badge>}
        </div>
        {hit.snippet && (
          <p className="text-[13px] text-muted-foreground">
            <Highlighted parts={hit.snippet} />
          </p>
        )}
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <Badge tone="neutral">{hit.status.name}</Badge>
          <span>{hit.project.name}</span>
          {hit.assignee && <span>· {hit.assignee.name}</span>}
        </p>
      </Link>
    </li>
  );
}

function ProjectRow({ hit, slug }: { hit: SearchProjectHit; slug: string }) {
  return (
    <li>
      <Link
        href={workspacePath(slug, `/projects/${hit.id}`)}
        className="flex items-center gap-3 px-4 py-3 text-[13px] hover:bg-hover focus-visible:bg-hover"
      >
        <FolderKanban className="size-4 text-muted-foreground" aria-hidden />
        <span className="font-mono font-semibold">{hit.key}</span>
        <span className="font-semibold">
          <Highlighted parts={hit.name} />
        </span>
        {hit.archived && <Badge tone="warning">Archived</Badge>}
      </Link>
    </li>
  );
}

function PersonRow({ hit, slug }: { hit: SearchPersonHit; slug: string }) {
  const name = hit.name.map((p) => p.text).join('');
  return (
    <li>
      <Link
        href={workspacePath(slug, `/people/${hit.id}`)}
        className="flex items-center gap-3 px-4 py-3 text-[13px] hover:bg-hover focus-visible:bg-hover"
      >
        <Avatar name={name} size="sm" />
        <span className="font-semibold">
          <Highlighted parts={hit.name} />
        </span>
        {hit.designation && <span className="text-muted-foreground">{hit.designation}</span>}
        {hit.email && <span className="ml-auto text-xs text-muted-foreground">{hit.email}</span>}
      </Link>
    </li>
  );
}

function CommentRow({ hit, slug, tz }: { hit: SearchCommentHit; slug: string; tz: string }) {
  return (
    <li>
      <Link
        href={workspacePath(slug, `/issues/${hit.issue.key}`)}
        className="block space-y-1 px-4 py-3 hover:bg-hover focus-visible:bg-hover"
      >
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <MessageSquare className="size-3.5" aria-hidden />
          <span className="font-semibold text-foreground">{hit.author?.name ?? 'Removed member'}</span>
          on <span className="font-mono font-semibold">{hit.issue.key}</span>
          <span className="truncate">{hit.issue.title}</span>
          <time dateTime={hit.createdAt}>{formatDateTime(hit.createdAt, tz)}</time>
        </p>
        <p className="text-[13px]">
          <Highlighted parts={hit.snippet} />
        </p>
      </Link>
    </li>
  );
}

function Group({
  kind,
  total,
  children,
  more,
}: {
  kind: SearchKind;
  total: number;
  children: React.ReactNode;
  more?: React.ReactNode;
}) {
  return (
    <Card className="overflow-hidden p-0">
      <h2 className="flex items-center justify-between border-b border-divider px-4 py-2.5 text-[13px] font-bold">
        {SEARCH_KIND_LABELS[kind]}
        <span className="tabular-nums text-muted-foreground">{total}</span>
      </h2>
      {total === 0 ? (
        <p className="px-4 py-4 text-[13px] text-muted-foreground">No {SEARCH_KIND_LABELS[kind].toLowerCase()} found.</p>
      ) : (
        <ul className="divide-y divide-divider" aria-label={SEARCH_KIND_LABELS[kind]}>
          {children}
        </ul>
      )}
      {more}
    </Card>
  );
}

function Results({
  data,
  kind,
  slug,
  tz,
  onKind,
  onPage,
}: {
  data: SearchResponse;
  kind: SearchKind | null;
  slug: string;
  tz: string;
  onKind: (k: SearchKind) => void;
  onPage: (p: number) => void;
}) {
  const show = (k: SearchKind) => kind === null || kind === k;
  const seeAll = (k: SearchKind, total: number, shown: number) =>
    kind === null && total > shown ? (
      <div className="border-t border-divider px-4 py-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => onKind(k)}>
          See all {total} {SEARCH_KIND_LABELS[k].toLowerCase()}
        </Button>
      </div>
    ) : kind === k && data[k] ? (
      <Pagination page={data.page} pageSize={data.pageSize} total={data[k]!.total} onPageChange={onPage} />
    ) : null;

  return (
    <div className="space-y-4">
      {data.jump && (
        <Card className="border-primary/60 p-0">
          <Link
            href={workspacePath(slug, `/issues/${data.jump.key}`)}
            className="flex flex-wrap items-center gap-2 px-4 py-3 text-[13px] hover:bg-hover focus-visible:bg-hover"
          >
            <CornerDownRight className="size-4 text-link" aria-hidden />
            <span>Go to</span>
            <span className="font-mono font-semibold">{data.jump.key}</span>
            <span className="font-semibold">{data.jump.title}</span>
            {data.jump.matchedKey !== data.jump.key && (
              <span className="text-xs text-muted-foreground">(this issue used to be {data.jump.matchedKey})</span>
            )}
          </Link>
        </Card>
      )}
      {show('issues') && data.issues && (
        <Group kind="issues" total={data.issues.total} more={seeAll('issues', data.issues.total, data.issues.items.length)}>
          {data.issues.items.map((h) => (
            <IssueRow key={h.id} hit={h} slug={slug} />
          ))}
        </Group>
      )}
      {show('projects') && data.projects && (
        <Group kind="projects" total={data.projects.total} more={seeAll('projects', data.projects.total, data.projects.items.length)}>
          {data.projects.items.map((h) => (
            <ProjectRow key={h.id} hit={h} slug={slug} />
          ))}
        </Group>
      )}
      {show('people') && data.people && (
        <Group kind="people" total={data.people.total} more={seeAll('people', data.people.total, data.people.items.length)}>
          {data.people.items.map((h) => (
            <PersonRow key={h.id} hit={h} slug={slug} />
          ))}
        </Group>
      )}
      {show('comments') && data.comments && (
        <Group kind="comments" total={data.comments.total} more={seeAll('comments', data.comments.total, data.comments.items.length)}>
          {data.comments.items.map((h) => (
            <CommentRow key={h.id} hit={h} slug={slug} tz={tz} />
          ))}
        </Group>
      )}
    </div>
  );
}

/**
 * Search everything the person may see: issues, projects, people and comments, grouped, with the
 * matching words marked. The query, the kind tab, the page and the issue filter all live in the
 * URL, so a link reproduces the same results for anyone with the same access.
 */
export function SearchScreen() {
  const { organization } = useOrg();
  const { params, update } = useUrlParams();
  const filter = useIssueFilterParam();

  const urlQ = params.get('q') ?? '';
  const kindParam = params.get('kind');
  const kind = isKind(kindParam) ? kindParam : null;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const archived = params.get('archived') === '1';

  // The box edits freely; the URL (and the request) follow once typing pauses.
  const [text, setText] = useState(urlQ);
  useEffect(() => setText(urlQ), [urlQ]);
  const typed = useDebouncedValue(text, 300);
  useEffect(() => {
    if (typed.trim() !== urlQ.trim()) update({ q: typed.trim() || undefined, page: undefined });
    // `update` changes with the URL; only a change in what was typed should write to it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed]);

  const q = urlQ.trim();
  const base = { q, filter: filter.json, includeArchived: archived ? ('1' as const) : undefined };

  const all = useQuery({
    queryKey: [...searchKey(organization.id), 'all', base],
    queryFn: () => searchApi.search(organization.id, base),
    enabled: q.length > 0,
    placeholderData: keepPreviousData,
  });
  const one = useQuery({
    queryKey: [...searchKey(organization.id), kind, page, base],
    queryFn: () =>
      searchApi.search(organization.id, { ...base, kind: kind!, page, pageSize: SEARCH_LIMITS.defaultPageSize }),
    enabled: q.length > 0 && kind !== null,
    placeholderData: keepPreviousData,
  });
  const active = kind === null ? all : one;
  const totals = all.data;

  const count = (k: SearchKind) => (totals?.[k] ? ` (${totals[k]!.total})` : '');
  const empty =
    active.data &&
    !active.data.jump &&
    SEARCH_KINDS.every((k) => !active.data![k] || active.data![k]!.total === 0);

  return (
    <PageContainer>
      <PageHeader title="Search" description={`Everything you can see in ${organization.name}.`} />
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput
          className="min-w-64 flex-1"
          label="Search everything"
          placeholder="Search issues, projects, people and comments, or type a key like WEB-12"
          value={text}
          onChange={setText}
        />
        <IssueFilterControl state={filter} onChange={() => update({ page: undefined })} />
        <label className="flex items-center gap-2 text-[13px]">
          <input
            type="checkbox"
            className="size-4 rounded border-border"
            checked={archived}
            onChange={(e) => update({ archived: e.target.checked ? '1' : undefined, page: undefined })}
          />
          Include archived projects
        </label>
      </div>

      <Tabs
        value={kind ?? 'all'}
        onValueChange={(v) => update({ kind: v === 'all' ? undefined : v, page: undefined }, 'push')}
      >
        <TabsList aria-label="Kind of result">
          <TabsTrigger value="all">All</TabsTrigger>
          {SEARCH_KINDS.map((k) => (
            <TabsTrigger key={k} value={k}>
              {SEARCH_KIND_LABELS[k]}
              {count(k)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {q.length === 0 ? (
        <EmptyState
          icon={SearchIcon}
          title="Search everything"
          description="Type a word, a person, or an issue key such as WEB-12. Filters narrow issues and comments."
        />
      ) : active.isPending ? (
        <div className="space-y-3" role="status" aria-label="Searching">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : active.isError ? (
        <div role="alert" className="space-y-2 rounded-input border border-danger/50 bg-danger/10 p-4 text-[13px]">
          <p className="font-semibold">
            {active.error instanceof ApiError && active.error.code === 'INVALID_FILTER'
              ? `The filter can’t be used: ${active.error.message}`
              : 'The search could not be completed.'}
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => void active.refetch()}>
              Try again
            </Button>
            {active.error instanceof ApiError && active.error.code === 'INVALID_FILTER' && (
              <Button size="sm" variant="ghost" onClick={() => update({ filter: undefined })}>
                Clear the filter
              </Button>
            )}
          </div>
        </div>
      ) : empty ? (
        <EmptyState
          icon={SearchIcon}
          title={`No results for “${q}”`}
          description="Check the spelling, try fewer words, or remove the filter. You only see what you have access to."
        />
      ) : (
        active.data && (
          <Results
            data={active.data}
            kind={kind}
            slug={organization.slug}
            tz={organization.timezone}
            onKind={(k) => update({ kind: k, page: undefined }, 'push')}
            onPage={(p) => update({ page: p > 1 ? String(p) : undefined })}
          />
        )
      )}
      <span className="sr-only" aria-live="polite">
        {active.data ? `${SEARCH_KINDS.reduce((n, k) => n + (active.data![k]?.total ?? 0), 0)} results` : ''}
      </span>
    </PageContainer>
  );
}
