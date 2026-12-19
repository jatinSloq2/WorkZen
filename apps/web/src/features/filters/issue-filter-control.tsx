'use client';

import { ListFilter } from 'lucide-react';
import { useState } from 'react';
import { EMPTY_FILTER, countFilterConditions } from '@work/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FilterBuilderDialog } from './filter-builder-dialog';
import { FilterChips } from './filter-chips';
import { useFilterLookup } from './use-filter-lookup';
import { useIssueFilterParam, type IssueFilterState } from './use-url-params';

export { useIssueFilterParam };

/**
 * The "Filter" button of the issue list, with the active filter shown as chips. The filter lives in
 * the URL, so copying the address shares exactly this list. `onChange` runs after a change, so
 * the list can go back to its first page.
 */
export function IssueFilterControl({
  state,
  onChange,
}: {
  state: IssueFilterState;
  onChange?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const lookup = useFilterLookup(state.tree);
  const count = countFilterConditions(state.tree);
  const apply = (tree: typeof state.tree) => {
    state.set(tree);
    onChange?.();
  };

  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <ListFilter className="size-4" aria-hidden /> Filter
        {count > 0 && <Badge tone="primary">{count}</Badge>}
      </Button>
      {state.broken && (
        <span role="alert" className="flex items-center gap-2 text-[13px] text-warning">
          The filter in this link could not be read, so it was ignored.
          <Button type="button" size="sm" variant="ghost" onClick={() => apply(EMPTY_FILTER)}>
            Dismiss
          </Button>
        </span>
      )}
      <FilterChips tree={state.tree} lookup={lookup} onChange={apply} />
      <FilterBuilderDialog
        open={open}
        onOpenChange={setOpen}
        value={state.tree}
        lookup={lookup}
        onApply={apply}
      />
    </>
  );
}
