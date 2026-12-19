'use client';

import { X } from 'lucide-react';
import type { FilterGroup, FilterNode } from '@work/shared';
import { removeAt, describeCondition, type NodePath } from './filter-model';
import type { FilterLookup } from './use-filter-lookup';

type Chip = { path: NodePath; text: string; group?: boolean };

/**
 * The active filter in words. A top-level condition is a chip you can remove; a nested group is
 * one chip that reads as its parts, joined by AND / OR, and is removed as a whole.
 */
function chipsOf(tree: FilterGroup, lookup: FilterLookup): Chip[] {
  const text = (node: FilterNode, parentOp: 'and' | 'or'): string => {
    if (node.type === 'condition') return describeCondition(node, lookup);
    const parts = node.children.map((c) => text(c, node.op)).filter(Boolean);
    const joined = parts.join(node.op === 'and' ? ' AND ' : ' OR ');
    return parts.length > 1 && node.op !== parentOp ? `(${joined})` : joined;
  };
  return tree.children.flatMap((child, i) => {
    const t = text(child, tree.op);
    return t ? [{ path: [i], text: t, group: child.type === 'group' }] : [];
  });
}

export function FilterChips({
  tree,
  lookup,
  onChange,
}: {
  tree: FilterGroup;
  lookup: FilterLookup;
  onChange: (next: FilterGroup) => void;
}) {
  const chips = chipsOf(tree, lookup);
  if (chips.length === 0) return null;
  return (
    <ul aria-label="Active filter" className="flex w-full flex-wrap items-center gap-1.5">
      {chips.map((chip, i) => (
        <li key={chip.path.join('.')} className="flex items-center gap-1.5">
          {i > 0 && (
            <span className="text-xs font-semibold uppercase text-subtle">{tree.op === 'and' ? 'and' : 'or'}</span>
          )}
          <button
            type="button"
            onClick={() => onChange(removeAt(tree, chip.path))}
            aria-label={`Remove filter: ${chip.text}`}
            className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-primary/60 bg-primary/15 px-2.5 py-1 text-xs font-semibold hover:bg-primary/25"
          >
            <span className="truncate">{chip.text}</span>
            <X className="size-3 shrink-0" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}
