import {
  BUILTIN_FILTER_FIELDS,
  CUSTOM_FIELD_OPERATORS,
  EMPTY_FILTER,
  FILTER_LIMITS,
  ISSUE_PRIORITY_LABELS,
  countFilterConditions,
  customFilterField,
  parseFilterJson,
  serializeFilter,
  type CustomFieldDto,
  type CustomFieldType,
  type FilterCondition,
  type FilterFieldSpec,
  type FilterGroup,
  type FilterNode,
  type FilterValueKind,
} from '@work/shared';

/**
 * The state logic of the filter builder, without any React: where a node is, adding, removing,
 * changing a field or an operator, and describing a condition in words. Kept pure so it can be
 * tested, and so the dialog stays a thin layer on top.
 */

/** What a status category is called on screen. */
export const CATEGORY_LABELS: Record<string, string> = {
  backlog: 'Backlog',
  todo: 'To do',
  in_progress: 'In progress',
  in_review: 'In review',
  testing: 'Testing',
  done: 'Done',
};

/** Where a node is: the child index at each level, from the root. The root is []. */
export type NodePath = number[];

const CUSTOM_PICKER: Record<CustomFieldType, FilterFieldSpec['picker']> = {
  text: 'text',
  link: 'text',
  number: 'number',
  date: 'date',
  single_select: 'options',
  multi_select: 'options',
  checkbox: 'checkbox',
  person: 'person',
};

/** Every field the builder offers: the built-in ones, then each custom field of the workspace. */
export function filterFields(custom: readonly CustomFieldDto[]): FilterFieldSpec[] {
  return [
    ...Object.values(BUILTIN_FILTER_FIELDS),
    ...custom
      .filter((f) => !f.deleted)
      .map(
        (f): FilterFieldSpec => ({
          id: customFilterField(f.id),
          label: f.name,
          picker: CUSTOM_PICKER[f.type],
          operators: CUSTOM_FIELD_OPERATORS[f.type],
        }),
      ),
  ];
}

export function defaultValue(kind: FilterValueKind): unknown {
  switch (kind) {
    case 'ids':
    case 'people':
    case 'categories':
    case 'priorities':
      return [];
    case 'date':
    case 'text':
      return '';
    case 'dateRange':
      return { from: '', to: '' };
    case 'days':
      return 7;
    case 'numberRange':
      return {};
    case 'bool':
      return true;
    case 'none':
      return undefined;
  }
}

const withValue = (kind: FilterValueKind): { value?: unknown } => {
  const v = defaultValue(kind);
  return v === undefined ? {} : { value: v };
};

/** A new condition for a field, starting on its first operator with an empty value. */
export function newCondition(field: FilterFieldSpec): FilterCondition {
  const [operator, spec] = Object.entries(field.operators)[0]!;
  return { type: 'condition', field: field.id, operator, ...withValue(spec.value) };
}

export const newGroup = (op: FilterGroup['op'] = 'or'): FilterGroup => ({ type: 'group', op, children: [] });

/** Switching field resets the operator and value, since neither carries over. */
export const changeField = (field: FilterFieldSpec): FilterCondition => newCondition(field);

/** Switching operator keeps the value when it is the same kind of value, and resets it otherwise. */
export function changeOperator(
  c: FilterCondition,
  field: FilterFieldSpec,
  operator: string,
): FilterCondition {
  const before = field.operators[c.operator]?.value;
  const after = field.operators[operator]?.value;
  if (!after) return c;
  return {
    type: 'condition',
    field: c.field,
    operator,
    ...(before === after && c.value !== undefined ? { value: c.value } : withValue(after)),
  };
}

// ---------- Tree edits (immutable) ----------

function mapAt(node: FilterNode, path: NodePath, fn: (n: FilterNode) => FilterNode | null): FilterNode | null {
  if (path.length === 0) return fn(node);
  if (node.type !== 'group') return node;
  const [index, ...rest] = path;
  const children = node.children.flatMap((child, i) => {
    if (i !== index) return [child];
    const next = mapAt(child, rest, fn);
    return next ? [next] : [];
  });
  return { ...node, children };
}

export const getNode = (root: FilterGroup, path: NodePath): FilterNode | undefined => {
  let node: FilterNode | undefined = root;
  for (const i of path) node = node?.type === 'group' ? node.children[i] : undefined;
  return node;
};

export const updateAt = (root: FilterGroup, path: NodePath, fn: (n: FilterNode) => FilterNode): FilterGroup =>
  mapAt(root, path, fn) as FilterGroup;

export const removeAt = (root: FilterGroup, path: NodePath): FilterGroup =>
  path.length === 0 ? root : (mapAt(root, path, () => null) as FilterGroup);

export const appendTo = (root: FilterGroup, groupPath: NodePath, child: FilterNode): FilterGroup =>
  updateAt(root, groupPath, (n) => (n.type === 'group' ? { ...n, children: [...n.children, child] } : n));

/** A group inside the group at `groupPath` would be one level deeper than it. */
export const canAddGroup = (groupPath: NodePath) => groupPath.length + 2 <= FILTER_LIMITS.maxDepth;
export const canAddCondition = (root: FilterGroup) => countFilterConditions(root) < FILTER_LIMITS.maxConditions;

// ---------- URL ----------

/** The filter in a URL parameter. A missing, blank or broken value is the empty filter. */
export function filterFromParam(raw: string | null | undefined): { tree: FilterGroup; broken: boolean } {
  if (!raw) return { tree: EMPTY_FILTER, broken: false };
  const parsed = parseFilterJson(raw);
  return parsed.ok ? { tree: parsed.tree, broken: false } : { tree: EMPTY_FILTER, broken: true };
}

export const filterToParam = (tree: FilterGroup): string | undefined => serializeFilter(tree) || undefined;

// ---------- Words ----------

const num = (n: number) => String(n);

export type DescribeLookup = {
  field: (id: string) => FilterFieldSpec | undefined;
  /** A readable name for an id used as a value (a status, a person, a project, an option). */
  name: (field: string, id: string) => string;
  formatDay: (day: string) => string;
};

function describeValue(kind: FilterValueKind, field: string, value: unknown, look: DescribeLookup): string {
  switch (kind) {
    case 'none':
      return '';
    case 'ids':
    case 'people':
    case 'categories':
    case 'priorities':
      return Array.isArray(value)
        ? value
            .map((v) =>
              kind === 'priorities'
                ? (ISSUE_PRIORITY_LABELS[v as keyof typeof ISSUE_PRIORITY_LABELS] ?? String(v))
                : v === 'me'
                  ? 'me'
                  : look.name(field, String(v)),
            )
            .join(', ')
        : '';
    case 'date':
      return typeof value === 'string' && value ? look.formatDay(value) : '';
    case 'dateRange': {
      const r = value as { from?: string; to?: string };
      return r?.from && r?.to ? `${look.formatDay(r.from)} and ${look.formatDay(r.to)}` : '';
    }
    case 'days':
      return typeof value === 'number' ? num(value) : '';
    case 'text':
      return typeof value === 'string' && value ? `“${value}”` : '';
    case 'numberRange': {
      const r = value as { min?: number | null; max?: number | null };
      const min = typeof r?.min === 'number' ? r.min : null;
      const max = typeof r?.max === 'number' ? r.max : null;
      return min !== null && max !== null
        ? `${num(min)} to ${num(max)}`
        : min !== null
          ? `at least ${num(min)}`
          : max !== null
            ? `at most ${num(max)}`
            : '';
    }
    case 'bool':
      return value === true ? 'yes' : 'no';
  }
}

/** "Status is any of In Progress, Testing". Falls back to the raw ids when a name is unknown. */
export function describeCondition(c: FilterCondition, look: DescribeLookup): string {
  const field = look.field(c.field);
  const operator = field?.operators[c.operator];
  if (!field || !operator) return `${c.field} ${c.operator}`;
  return [field.label, operator.label, describeValue(operator.value, c.field, c.value, look)]
    .filter((p) => p !== '')
    .join(' ');
}
