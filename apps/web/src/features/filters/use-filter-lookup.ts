'use client';

import { useQueries, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { CustomFieldDto, FilterCondition, FilterFieldSpec, FilterGroup, FilterNode } from '@work/shared';
import { customFieldIdOf } from '@work/shared';
import { useCustomFields } from '@/features/custom-fields/hooks';
import { issuesApi } from '@/features/issues/api';
import { useIssueMeta } from '@/features/issues/hooks';
import { useOrg } from '@/features/organizations/org-context';
import { peopleApi } from '@/features/people/api';
import { projectsApi } from '@/features/projects/api';
import { formatDateOnly } from '@/lib/format';
import { CATEGORY_LABELS, filterFields, type DescribeLookup } from './filter-model';

const conditionsOf = (node: FilterNode): FilterCondition[] =>
  node.type === 'condition' ? [node] : node.children.flatMap(conditionsOf);

const PERSON_FIELDS = new Set(['assignee', 'reporter', 'reviewer']);
const ISSUE_FIELDS = new Set(['parent', 'epic']);
const unique = (xs: string[]) => [...new Set(xs)];
const ids = (c: FilterCondition) => (Array.isArray(c.value) ? (c.value as unknown[]).map(String) : []);

export type FilterLookup = DescribeLookup & {
  /** Every field the builder offers, built-in and custom. */
  fields: FilterFieldSpec[];
  customFields: CustomFieldDto[];
  isLoading: boolean;
};

/**
 * Everything needed to show a filter in words: the fields, and a name for every id in it. Names of
 * statuses, types, labels and custom options come from data that is cached anyway. People, issues
 * and projects are looked up only for the ids the filter actually uses.
 */
export function useFilterLookup(tree: FilterGroup): FilterLookup {
  const { organization } = useOrg();
  const orgId = organization.id;
  const meta = useIssueMeta(orgId);
  const { fields: customFields, isLoading: loadingFields } = useCustomFields(orgId);
  const fields = useMemo(() => filterFields(customFields), [customFields]);

  const conditions = useMemo(() => conditionsOf(tree), [tree]);
  const customType = useMemo(() => new Map(customFields.map((f) => [f.id, f.type])), [customFields]);
  const isPerson = (c: FilterCondition) => {
    if (PERSON_FIELDS.has(c.field)) return true;
    const id = customFieldIdOf(c.field);
    return id !== null && customType.get(id) === 'person';
  };
  const memberIds = unique(conditions.filter(isPerson).flatMap(ids).filter((v) => v !== 'me')).slice(0, 30);
  const issueIds = unique(conditions.filter((c) => ISSUE_FIELDS.has(c.field)).flatMap(ids)).slice(0, 30);
  const needsProjects = conditions.some((c) => c.field === 'project');

  const members = useQueries({
    queries: memberIds.map((id) => ({
      queryKey: ['filter-name', 'member', orgId, id],
      queryFn: () => peopleApi.get(orgId, id).then((p) => p.name),
      staleTime: Infinity,
      retry: false,
    })),
  });
  const issues = useQueries({
    queries: issueIds.map((id) => ({
      queryKey: ['filter-name', 'issue', orgId, id],
      queryFn: () => issuesApi.get(orgId, id).then((i) => i.key),
      staleTime: Infinity,
      retry: false,
    })),
  });
  const projects = useQuery({
    queryKey: ['filter-name', 'projects', orgId],
    queryFn: () => projectsApi.list(orgId, { pageSize: 100 }),
    enabled: needsProjects,
    staleTime: 60_000,
  });

  const names = useMemo(() => {
    const m = new Map<string, string>();
    meta.data?.statuses.forEach((s) => m.set(`status:${s.id}`, s.name));
    meta.data?.types.forEach((t) => m.set(`type:${t.id}`, t.name));
    meta.data?.labels.forEach((l) => m.set(`labels:${l.id}`, l.name));
    projects.data?.items.forEach((p) => m.set(`project:${p.id}`, `${p.key} · ${p.name}`));
    customFields.forEach((f) => f.options.forEach((o) => m.set(`option:${o.id}`, o.label)));
    memberIds.forEach((id, i) => {
      const n = members[i]?.data;
      if (n) m.set(`person:${id}`, n);
    });
    issueIds.forEach((id, i) => {
      const k = issues[i]?.data;
      if (k) m.set(`issue:${id}`, k);
    });
    return m;
    // The query results are new arrays on every render, so key off what they contain.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta.data, projects.data, customFields, memberIds.join(), issueIds.join(), members.map((q) => q.data).join('|'), issues.map((q) => q.data).join('|')]);

  return {
    fields,
    customFields,
    isLoading: meta.isLoading || loadingFields,
    field: (id) => fields.find((f) => f.id === id),
    formatDay: formatDateOnly,
    name: (field, id) => {
      if (field === 'statusCategory') return CATEGORY_LABELS[id] ?? id;
      const kind = field.startsWith('cf:') ? (customType.get(customFieldIdOf(field) ?? '') === 'person' ? 'person' : 'option') : PERSON_FIELDS.has(field) ? 'person' : ISSUE_FIELDS.has(field) ? 'issue' : field;
      return names.get(`${kind}:${id}`) ?? `${id.slice(0, 8)}…`;
    },
  };
}
