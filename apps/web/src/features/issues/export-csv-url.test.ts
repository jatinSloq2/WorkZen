import { describe, expect, it } from 'vitest';
import { EMPTY_FILTER, serializeFilter, type FilterGroup } from '@work/shared';
import { issueExportHint, issueExportUrl } from './export-csv-url';

const ORG = '11111111-1111-4111-8111-111111111111';
const PROJECT = '22222222-2222-4222-8222-222222222222';
const base = `/api/v1/organizations/${ORG}/exports/issues`;

const tree: FilterGroup = {
  type: 'group',
  op: 'and',
  children: [
    { type: 'condition', field: 'priority', operator: 'is_any_of', value: ['high'] },
    {
      type: 'group',
      op: 'or',
      children: [
        { type: 'condition', field: 'assignee', operator: 'is_any_of', value: ['me'] },
        { type: 'condition', field: 'title', operator: 'contains', value: 'a&b #1' },
      ],
    },
  ],
};

describe('the export address', () => {
  it('is the plain export when nothing is filtered', () => {
    expect(issueExportUrl(ORG)).toBe(base);
    expect(issueExportUrl(ORG, {})).toBe(base);
    expect(issueExportUrl(ORG, { filter: serializeFilter(EMPTY_FILTER) || undefined })).toBe(base);
  });

  it('carries the project the page is scoped to', () => {
    expect(issueExportUrl(ORG, { projectId: PROJECT })).toBe(`${base}?projectId=${PROJECT}`);
  });

  it('carries the current filter, and it reads back as the same tree', () => {
    const json = serializeFilter(tree);
    const url = issueExportUrl(ORG, { filter: json });
    const sent = new URL(url, 'http://localhost').searchParams.get('filter');
    expect(sent).toBe(json);
    expect(JSON.parse(sent!)).toEqual(tree);
  });

  it('carries the filter and the project together, and escapes both', () => {
    const json = serializeFilter(tree);
    const url = issueExportUrl(ORG, { projectId: PROJECT, filter: json });
    const params = new URL(url, 'http://localhost').searchParams;
    expect(params.get('projectId')).toBe(PROJECT);
    expect(params.get('filter')).toBe(json);
    // Characters that mean something in a query string must not leak out of the value.
    expect(url).not.toContain('a&b #1');
    expect([...params.keys()].sort()).toEqual(['filter', 'projectId']);
  });
});

describe('the help text', () => {
  it('says whether the file is the filtered list', () => {
    expect(issueExportHint({ filtered: true })).toMatch(/match the current filter/);
    expect(issueExportHint({ filtered: true, projectId: PROJECT })).toMatch(/in this project that match/);
    expect(issueExportHint({ filtered: false })).toMatch(/every issue you can see/i);
    expect(issueExportHint({ filtered: false, projectId: PROJECT })).toMatch(/every issue in this project/i);
  });

  it('never claims the old "list filters are not applied"', () => {
    for (const filtered of [true, false]) {
      expect(issueExportHint({ filtered })).not.toMatch(/filters are not applied/i);
    }
  });
});
