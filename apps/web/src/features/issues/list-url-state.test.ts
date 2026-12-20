import { describe, expect, it } from 'vitest';
import { issueExportUrl } from './export-csv-url';
import {
  DEFAULT_LIST_FILTERS,
  cfToFilters,
  filtersToChanges,
  filtersToSearch,
  isFiltered,
  issueQueryOf,
  readListFilters,
  type ListFilters,
} from './list-url-state';

const ORG = '11111111-1111-4111-8111-111111111111';
const PROJECT = '22222222-2222-4222-8222-222222222222';
const MEMBER = '33333333-3333-4333-8333-333333333333';
const LABEL = '44444444-4444-4444-8444-444444444444';
const read = (search: string) => readListFilters(new URLSearchParams(search));

const busy: ListFilters = {
  q: 'login & logout',
  category: 'in_progress',
  priority: 'high',
  assignee: MEMBER,
  labelId: LABEL,
  state: 'all',
  overdue: true,
  topLevel: true,
  cf: [`${LABEL}:red`, `${MEMBER}:10..20`],
};

/** What the list sends to the API, minus paging and sorting, as text. */
const asSearch = (q: ReturnType<typeof issueQueryOf>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (Array.isArray(v)) v.forEach((x) => p.append(k, x));
    else if (v !== undefined && v !== '') p.set(k, String(v));
  }
  return p;
};

describe('the list filters in the URL', () => {
  it('reads an old link, with none of the parameters, as open issues and no filter', () => {
    expect(read('')).toEqual(DEFAULT_LIST_FILTERS);
    expect(read('filter=%7B%7D')).toEqual(DEFAULT_LIST_FILTERS);
    expect(DEFAULT_LIST_FILTERS.state).toBe('open');
  });

  it('writes nothing for the defaults and reads back exactly what it wrote', () => {
    expect(filtersToSearch(DEFAULT_LIST_FILTERS)).toBe('');
    const search = filtersToSearch(busy);
    expect(read(search)).toEqual(busy);
    // The parameters are named as the API names them.
    expect([...new URLSearchParams(search).keys()].sort()).toEqual(
      ['assignee', 'category', 'cf', 'cf', 'labelId', 'overdue', 'priority', 'q', 'state', 'topLevel'].sort(),
    );
  });

  it('round-trips each switch on its own', () => {
    for (const patch of [
      { state: 'all' as const },
      { state: 'closed' as const },
      { overdue: true },
      { topLevel: true },
      { q: 'a b' },
      { assignee: 'me' },
      { assignee: 'none' },
    ]) {
      const f = { ...DEFAULT_LIST_FILTERS, ...patch };
      expect(read(filtersToSearch(f))).toEqual(f);
    }
  });

  it('turns "Open only" off with state=all and back on by removing the parameter', () => {
    expect(filtersToChanges({ state: 'all' })).toEqual({ state: 'all' });
    expect(filtersToChanges({ state: 'open' })).toEqual({ state: undefined });
    expect(read('state=all').state).toBe('all');
    expect(read('state=open').state).toBe('open');
  });

  it('ignores a value the API would refuse, so a hand-edited link cannot break the list or the export', () => {
    const f = read('category=nope&priority=urgentish&assignee=someone&labelId=1&state=weird&q=' + 'x'.repeat(300));
    expect(f).toEqual({ ...DEFAULT_LIST_FILTERS, q: 'x'.repeat(100) });
    expect(read(`cf=${'a'.repeat(301)}&cf=`).cf).toEqual([]);
    expect(read('cf=a:1&cf=b:2&cf=c:3&cf=d:4&cf=e:5&cf=f:6').cf).toHaveLength(5);
  });

  it('keeps cf chips readable', () => {
    const chips = cfToFilters([`${LABEL}:red`, 'broken'], [{ id: LABEL, name: 'Colour' }]);
    expect(chips).toEqual([{ fieldId: LABEL, value: 'red', text: 'Colour: red' }]);
    expect(cfToFilters([`${LABEL}:red`], [], new Map([[`${LABEL}:red`, 'Colour: Red']]))[0]!.text).toBe(
      'Colour: Red',
    );
  });
});

describe('the Export CSV address equals what the list is showing', () => {
  const cases: [string, string, { projectId?: string; assignee?: string }, string | undefined][] = [
    ['the default list', '', {}, undefined],
    ['open only turned off', 'state=all', {}, undefined],
    ['a search and a priority', 'q=login&priority=high', {}, undefined],
    ['everything at once', filtersToSearch(busy), {}, undefined],
    ['a project page', 'overdue=1', { projectId: PROJECT }, undefined],
    ['with the advanced filter', 'state=closed', { projectId: PROJECT }, '{"type":"group","op":"and","children":[]}'],
    ['a page that pins the assignee', `assignee=${MEMBER}`, { assignee: 'me' }, undefined],
  ];

  it.each(cases)('%s', (_name, search, fixed, advanced) => {
    const filters = read(search);
    const listQuery = issueQueryOf(filters, fixed, advanced);
    const exportUrl = new URL(issueExportUrl(ORG, listQuery), 'http://localhost');
    const sent = exportUrl.searchParams;
    const shown = asSearch(listQuery);
    // The same parameters with the same values, in the same order, and nothing else.
    expect([...sent.entries()].sort()).toEqual([...shown.entries()].sort());
    // Paging and sorting never go to the export, which refuses parameters it does not apply.
    for (const k of ['page', 'pageSize', 'sort', 'order']) expect(sent.has(k)).toBe(false);
    // Finished issues the list hides are not in the file either: Open only is state=open for both.
    expect(sent.get('state')).toBe(filters.state === 'all' ? null : filters.state);
    expect(exportUrl.pathname).toBe(`/api/v1/organizations/${ORG}/exports/issues`);
  });

  it('is the open issues by default, as the list is', () => {
    expect(new URL(issueExportUrl(ORG, issueQueryOf(read(''))), 'http://x').searchParams.get('state')).toBe(
      'open',
    );
  });

  it('lets a pinned project or assignee win over the URL, for the list and the export alike', () => {
    const q = issueQueryOf(read(`assignee=${MEMBER}`), { assignee: 'me', projectId: PROJECT });
    expect(q.assignee).toBe('me');
    expect(q.projectId).toBe(PROJECT);
  });

  it('escapes what the person typed', () => {
    const url = issueExportUrl(ORG, issueQueryOf(read(filtersToSearch(busy))));
    expect(url).not.toContain('login & logout');
    expect(new URL(url, 'http://x').searchParams.get('q')).toBe('login & logout');
    expect(new URL(url, 'http://x').searchParams.getAll('cf')).toEqual(busy.cf);
  });

  it('knows when the list is narrower than everything', () => {
    expect(isFiltered(read('state=all'))).toBe(false);
    expect(isFiltered(read(''))).toBe(true);
    expect(isFiltered(read('state=all&q=x'))).toBe(true);
    expect(isFiltered(read('state=all'), '{"a":1}')).toBe(true);
  });
});
