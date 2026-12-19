import type { SearchQuery, SearchResponse } from '@work/shared';
import { api, queryString } from '@/lib/api-client';

/** What the screen sends. `filter` is the filter tree as JSON text. */
export type SearchParams = Partial<
  Pick<SearchQuery, 'kind' | 'page' | 'pageSize' | 'projectId' | 'includeArchived'>
> & { q: string; filter?: string };

export const searchApi = {
  search: (orgId: string, params: SearchParams) =>
    api<SearchResponse>(`/organizations/${orgId}/search${queryString(params)}`),
};

export const searchKey = (orgId: string) => ['search', orgId] as const;
