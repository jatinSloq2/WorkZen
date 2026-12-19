'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  EMPTY_FILTER,
  FILTER_LIMITS,
  isEmptyFilter,
  validateFilterTree,
  type FilterCondition,
  type FilterCustomField,
  type FilterGroup,
  type FilterProblem,
} from '@work/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SelectField } from '@/components/ui/select';
import { FilterValueInput } from './filter-value-input';
import {
  appendTo,
  canAddCondition,
  canAddGroup,
  changeField,
  changeOperator,
  newCondition,
  newGroup,
  removeAt,
  updateAt,
  type NodePath,
} from './filter-model';
import type { FilterLookup } from './use-filter-lookup';

const pathKey = (path: NodePath) => path.map((i) => `children.${i}`).join('.');

type Ctx = {
  root: FilterGroup;
  setRoot: (next: FilterGroup) => void;
  lookup: FilterLookup;
  problems: FilterProblem[];
  /** Shown only after the person has tried to apply, so an empty new condition is not scolded. */
  showProblems: boolean;
};

function ConditionRow({ condition, path, ctx }: { condition: FilterCondition; path: NodePath; ctx: Ctx }) {
  const { lookup, root, setRoot } = ctx;
  const field = lookup.field(condition.field);
  const key = pathKey(path);
  const mine = ctx.showProblems ? ctx.problems.filter((p) => p.path.startsWith(key)) : [];
  const replace = (next: FilterCondition) => setRoot(updateAt(root, path, () => next));
  const operator = field?.operators[condition.operator];
  const rowId = `filter-${key.replace(/\./g, '-')}`;

  return (
    <li className="space-y-1 rounded-input border border-border bg-surface p-2">
      <div className="flex flex-wrap items-start gap-2">
        <SelectField
          aria-label="Field"
          className="w-44"
          value={condition.field}
          onValueChange={(id) => {
            const next = lookup.field(id);
            if (next) replace(changeField(next));
          }}
          options={lookup.fields.map((f) => ({ value: f.id, label: f.label }))}
        />
        {field && (
          <SelectField
            aria-label={`Operator for ${field.label}`}
            className="w-44"
            value={condition.operator}
            onValueChange={(op) => replace(changeOperator(condition, field, op))}
            options={Object.entries(field.operators).map(([value, o]) => ({ value, label: o.label }))}
          />
        )}
        {field && operator && (
          <div className="min-w-0 flex-1" id={rowId}>
            <FilterValueInput
              field={field}
              condition={condition}
              kind={operator.value}
              lookup={lookup}
              invalid={mine.some((p) => p.path.endsWith('.value'))}
              onChange={(value) => replace({ ...condition, value })}
            />
          </div>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Remove condition"
          onClick={() => setRoot(removeAt(root, path))}
        >
          <Trash2 className="size-4" aria-hidden />
        </Button>
      </div>
      {mine.map((p) => (
        <p key={p.path} role="alert" className="text-[13px] text-danger">
          {p.message}
        </p>
      ))}
    </li>
  );
}

function GroupEditor({ group, path, ctx }: { group: FilterGroup; path: NodePath; ctx: Ctx }) {
  const { root, setRoot, lookup } = ctx;
  const isRoot = path.length === 0;
  const addCondition = () => {
    const first = lookup.fields[0];
    if (first) setRoot(appendTo(root, path, newCondition(first)));
  };
  return (
    <div className={isRoot ? 'space-y-3' : 'space-y-3 rounded-input border-l-2 border-primary/60 bg-elevated/50 p-3'}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-semibold">{isRoot ? 'Show issues that match' : 'Match'}</span>
        <SelectField
          aria-label={isRoot ? 'Match all or any' : 'Match all or any in this group'}
          className="w-36"
          value={group.op}
          onValueChange={(op) => setRoot(updateAt(root, path, (n) => (n.type === 'group' ? { ...n, op: op as 'and' | 'or' } : n)))}
          options={[
            { value: 'and', label: 'all of these' },
            { value: 'or', label: 'any of these' },
          ]}
        />
        {!isRoot && (
          <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={() => setRoot(removeAt(root, path))}>
            <Trash2 className="size-4" aria-hidden /> Remove group
          </Button>
        )}
      </div>
      {group.children.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">Nothing here yet. Add a condition.</p>
      ) : (
        <ul className="space-y-2">
          {group.children.map((child, i) =>
            child.type === 'condition' ? (
              <ConditionRow key={i} condition={child} path={[...path, i]} ctx={ctx} />
            ) : (
              <li key={i}>
                <GroupEditor group={child} path={[...path, i]} ctx={ctx} />
              </li>
            ),
          )}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="secondary" disabled={!canAddCondition(root)} onClick={addCondition}>
          <Plus className="size-4" aria-hidden /> Add condition
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={!canAddGroup(path)}
          title={canAddGroup(path) ? undefined : `Groups can be nested ${FILTER_LIMITS.maxDepth} levels deep`}
          onClick={() => setRoot(appendTo(root, path, newGroup(group.op === 'and' ? 'or' : 'and')))}
        >
          <Plus className="size-4" aria-hidden /> Add group
        </Button>
      </div>
    </div>
  );
}

/**
 * Build a filter: conditions and nested AND / OR groups. The draft is checked with the same
 * rules the server applies (validateFilterTree), so what Apply accepts the API accepts.
 */
export function FilterBuilderDialog({
  open,
  onOpenChange,
  value,
  lookup,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: FilterGroup;
  lookup: FilterLookup;
  onApply: (tree: FilterGroup) => void;
}) {
  const [draft, setDraft] = useState<FilterGroup>(value);
  const [tried, setTried] = useState(false);
  const customMap = useMemo(
    () => new Map<string, FilterCustomField>(lookup.customFields.map((f) => [f.id, { id: f.id, name: f.name, type: f.type }])),
    [lookup.customFields],
  );
  const problems = useMemo(() => validateFilterTree(draft, customMap), [draft, customMap]);

  // Each time the dialog opens it starts from what is applied now.
  useEffect(() => {
    if (open) {
      setDraft(value);
      setTried(false);
    }
    // Only when it opens: edits made while open must not be overwritten by a new `value`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Filter issues</DialogTitle>
          <DialogDescription>
            Combine conditions with “all of these” or “any of these”. Groups can be nested up to{' '}
            {FILTER_LIMITS.maxDepth} levels, with up to {FILTER_LIMITS.maxConditions} conditions.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto pr-1">
          <GroupEditor
            group={draft}
            path={[]}
            ctx={{ root: draft, setRoot: setDraft, lookup, problems, showProblems: tried }}
          />
        </div>
        {tried && problems.some((p) => !p.path.includes('children')) && (
          <p role="alert" className="text-[13px] text-danger">
            {problems.find((p) => !p.path.includes('children'))?.message}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => setDraft(EMPTY_FILTER)} disabled={isEmptyFilter(draft)}>
            Clear all
          </Button>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => {
              if (problems.length > 0) {
                setTried(true);
                return;
              }
              onApply(draft);
              onOpenChange(false);
            }}
          >
            Apply filter
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
