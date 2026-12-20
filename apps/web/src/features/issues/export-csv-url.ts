import type { SharedIssueQuery } from './list-url-state';

/**
 * Phase 12B-4. The address the Export CSV button downloads from. Kept apart from the component so a
 * test can check, without a browser, that the file asked for is the one the person is looking at.
 *
 * `filter` is the advanced filter exactly as the issue list sends it (the normalized JSON from
 * `useIssueFilterParam().json`, undefined when there is none). `projectId` is the project the page
 * is scoped to. The server reads, checks and applies both with the same code as the list.
 */
export function issueExportUrl(
  organizationId: string,
  scope: Partial<SharedIssueQuery> = {},
): string {
  const params = new URLSearchParams();
  // The list's own parameters, with the list's meaning. Paging and sorting are not sent.
  for (const key of ['projectId', 'q', 'category', 'priority', 'assignee', 'labelId', 'state', 'overdue', 'topLevel'] as const) {
    const value = scope[key];
    if (value) params.set(key, value);
  }
  for (const v of scope.cf ?? []) params.append('cf', v);
  if (scope.filter) params.set('filter', scope.filter);
  const query = params.toString();
  return `/api/v1/organizations/${encodeURIComponent(organizationId)}/exports/issues${query ? `?${query}` : ''}`;
}

/** The help text under the button: what the file will hold. */
export function issueExportHint(scope: { projectId?: string; filtered: boolean }): string {
  const what = scope.filtered
    ? `Exports the issues ${scope.projectId ? 'in this project ' : ''}that match the current filter, search and Open only setting.`
    : scope.projectId
      ? 'Exports every issue in this project you can see.'
      : 'Exports every issue you can see.';
  return `${what} It is the list you see, without paging.`;
}
