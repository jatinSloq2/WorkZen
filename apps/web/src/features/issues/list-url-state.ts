import {
  ISSUE_PRIORITIES,
  MAX_CUSTOM_FILTERS,
  STATUS_CATEGORIES,
  type IssueListQuery,
} from '@work/shared';

/**
 * Phase 12B-4 (gaps). The issue list's search, "Open only" switch and quick filters used to live in
 * the component's state, so the Export CSV button could not see them. They now live in the URL, in
 * parameters named as the API names them, and BOTH the list and the export are built from the same
 * object (`issueQueryOf`). Nothing here touches React, so a test can prove the two agree.
 *
 * Old links keep working: a URL with none of these parameters means "open issues, no filter", which
 * is what the list showed before, and `filter` (the advanced tree) is untouched.
 *
 * URL parameter    meaning                                 absent means
 *   q              search text (title or key)              no search
 *   category       one status category                     any
 *   priority       one priority                            any
 *   assignee       me | none | member id                    anyone
 *   labelId        one label                               any
 *   state          open | closed | all                     open  (the "Open only" switch is on)
 *   overdue        1                                       off
 *   topLevel       1  ("Hide subtasks")                    off
 *   cf             <fieldId>:<value>, repeated             none
 */

export type ListFilters = {
  q: string;
  category: string;
  priority: string;
  assignee: string;
  labelId: string;
  /** `open` is the default and is not written to the URL. */
  state: 'open' | 'closed' | 'all';
  overdue: boolean;
  topLevel: boolean;
  cf: string[];
};

export const DEFAULT_LIST_FILTERS: ListFilters = {
  q: '',
  category: '',
  priority: '',
  assignee: '',
  labelId: '',
  state: 'open',
  overdue: false,
  topLevel: false,
  cf: [],
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_Q = 100;
const MAX_CF_LEN = 300;

/** Anything with `get` and `getAll`, which both `URLSearchParams` and Next's search params have. */
export type ParamsReader = { get(name: string): string | null; getAll(name: string): string[] };

/**
 * Reads the list's parameters from a URL. A value the API would refuse is ignored here (as if it
 * were absent), so a hand-edited link can never make the list or the export answer 422.
 */
export function readListFilters(params: ParamsReader): ListFilters {
  const one = (name: string) => params.get(name) ?? '';
  const category = one('category');
  const priority = one('priority');
  const assignee = one('assignee');
  const labelId = one('labelId');
  const state = one('state');
  return {
    q: one('q').trim().slice(0, MAX_Q),
    category: (STATUS_CATEGORIES as readonly string[]).includes(category) ? category : '',
    priority: (ISSUE_PRIORITIES as readonly string[]).includes(priority) ? priority : '',
    assignee: assignee === 'me' || assignee === 'none' || UUID.test(assignee) ? assignee : '',
    labelId: UUID.test(labelId) ? labelId : '',
    state: state === 'all' || state === 'closed' ? state : 'open',
    overdue: one('overdue') === '1',
    topLevel: one('topLevel') === '1',
    cf: params
      .getAll('cf')
      .filter((v) => v.length > 0 && v.length <= MAX_CF_LEN)
      .slice(0, MAX_CUSTOM_FILTERS),
  };
}

/** What `useUrlParams().update` should set for a change. Defaults are removed from the URL. */
export function filtersToChanges(
  patch: Partial<ListFilters>,
): Record<string, string | string[] | undefined> {
  const out: Record<string, string | string[] | undefined> = {};
  if ('q' in patch) out.q = patch.q?.trim() || undefined;
  if ('category' in patch) out.category = patch.category || undefined;
  if ('priority' in patch) out.priority = patch.priority || undefined;
  if ('assignee' in patch) out.assignee = patch.assignee || undefined;
  if ('labelId' in patch) out.labelId = patch.labelId || undefined;
  if ('state' in patch) out.state = patch.state === 'open' ? undefined : patch.state;
  if ('overdue' in patch) out.overdue = patch.overdue ? '1' : undefined;
  if ('topLevel' in patch) out.topLevel = patch.topLevel ? '1' : undefined;
  if ('cf' in patch) out.cf = patch.cf && patch.cf.length > 0 ? patch.cf : undefined;
  return out;
}

/** The URL query string that holds exactly these filters (defaults omitted). For tests and links. */
export function filtersToSearch(filters: ListFilters): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(filtersToChanges(filters))) {
    if (Array.isArray(value)) for (const v of value) search.append(key, v);
    else if (value) search.set(key, value);
  }
  return search.toString();
}

/** What the list shows beyond its fixed scope: the search parameters both the list and export send. */
export type SharedIssueQuery = Pick<
  IssueListQuery,
  'q' | 'projectId' | 'category' | 'priority' | 'assignee' | 'labelId' | 'state' | 'overdue' | 'topLevel' | 'cf'
> & { filter?: string };

/**
 * The one place the list's filter parameters are built. The list adds paging and sorting to this;
 * the export sends it as it is (the export API takes the list's own parameters, minus paging and
 * sorting). `fixed` is what the page pins (a project, or "mine"), and wins over the URL.
 */
export function issueQueryOf(
  filters: ListFilters,
  fixed: { projectId?: string | undefined; assignee?: string | undefined } = {},
  filterJson?: string,
): SharedIssueQuery {
  return {
    q: filters.q || undefined,
    projectId: fixed.projectId,
    category: (filters.category || undefined) as SharedIssueQuery['category'],
    priority: (filters.priority || undefined) as SharedIssueQuery['priority'],
    assignee: (fixed.assignee ?? (filters.assignee || undefined)) as SharedIssueQuery['assignee'],
    labelId: filters.labelId || undefined,
    // "Open only" on is state=open; off shows both, which the API calls "no state".
    state: filters.state === 'all' ? undefined : filters.state,
    overdue: filters.overdue ? '1' : undefined,
    topLevel: filters.topLevel ? '1' : undefined,
    cf: filters.cf.length > 0 ? filters.cf : undefined,
    filter: filterJson,
  };
}

/** True when the list shows less than everything the person can see. */
export const isFiltered = (filters: ListFilters, filterJson?: string): boolean =>
  Boolean(
    filters.q ||
      filters.category ||
      filters.priority ||
      filters.assignee ||
      filters.labelId ||
      filters.overdue ||
      filters.topLevel ||
      filters.cf.length > 0 ||
      filters.state !== 'all' ||
      filterJson,
  );

/**
 * The `cf` parameters as the chips the list shows. `texts` remembers the label of a chip added on
 * this screen; after a reload the chip shows the field name and the raw value.
 */
export function cfToFilters(
  cf: readonly string[],
  fields: readonly { id: string; name: string }[],
  texts: ReadonlyMap<string, string> = new Map(),
): { fieldId: string; value: string; text: string }[] {
  return cf.flatMap((raw) => {
    const at = raw.indexOf(':');
    if (at <= 0) return [];
    const fieldId = raw.slice(0, at);
    const value = raw.slice(at + 1);
    const name = fields.find((f) => f.id === fieldId)?.name ?? 'Field';
    return [{ fieldId, value, text: texts.get(raw) ?? `${name}: ${value}` }];
  });
}
