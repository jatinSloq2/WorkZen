'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo } from 'react';
import { serializeFilter, type FilterGroup } from '@work/shared';
import { filterFromParam, filterToParam } from './filter-model';

/** Reads the URL's query parameters and changes some of them without touching the others. */
export function useUrlParams() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const update = useCallback(
    (
      changes: Record<string, string | string[] | undefined>,
      mode: 'replace' | 'push' = 'replace',
    ) => {
      const next = new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(changes)) {
        // A list value (for example repeated `cf`) replaces every earlier copy of the parameter.
        next.delete(key);
        if (Array.isArray(value)) for (const v of value) next.append(key, v);
        else if (value) next.set(key, value);
      }
      const qs = next.toString();
      const href = qs ? `${pathname}?${qs}` : pathname;
      if (mode === 'push') router.push(href, { scroll: false });
      else router.replace(href, { scroll: false });
    },
    [params, pathname, router],
  );

  return { params, update };
}

export type IssueFilterState = {
  /** The filter tree in the URL, or the empty filter. */
  tree: FilterGroup;
  /** The normalized JSON to send to the API, or undefined when there is nothing to filter by. */
  json: string | undefined;
  /** The URL had a filter that could not be read. It is ignored, and the screen says so. */
  broken: boolean;
  set: (tree: FilterGroup) => void;
};

/**
 * The advanced filter of the issue list, kept in the `filter` URL parameter so a link reproduces
 * the same list. The parameter is plain JSON, limited in size by the API.
 */
export function useIssueFilterParam(): IssueFilterState {
  const { params, update } = useUrlParams();
  const raw = params.get('filter');
  const { tree, broken } = useMemo(() => filterFromParam(raw), [raw]);
  const json = broken ? undefined : serializeFilter(tree) || undefined;
  return { tree, json, broken, set: (next) => update({ filter: filterToParam(next) }) };
}
