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
  scope: { projectId?: string; filter?: string } = {},
): string {
  const params = new URLSearchParams();
  if (scope.projectId) params.set('projectId', scope.projectId);
  if (scope.filter) params.set('filter', scope.filter);
  const query = params.toString();
  return `/api/v1/organizations/${encodeURIComponent(organizationId)}/exports/issues${query ? `?${query}` : ''}`;
}

/** The help text under the button: what the file will hold. */
export function issueExportHint(scope: { projectId?: string; filtered: boolean }): string {
  const what = scope.filtered
    ? `Exports the issues ${scope.projectId ? 'in this project ' : ''}that match the current filter.`
    : scope.projectId
      ? 'Exports every issue in this project you can see.'
      : 'Exports every issue you can see.';
  return `${what} Search and the quick filters above the list are not included.`;
}
