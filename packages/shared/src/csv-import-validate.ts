import {
  IMPORT_LABEL_SEPARATOR_CHARS,
  IMPORT_MAX_PROBLEMS_PER_ROW,
  type ImportDateFormat,
  type ImportMapping,
  type ImportOptions,
  type ImportPreviewSummaryDto,
  type ImportProblemDto,
  type ImportRowProblemsDto,
  type ImportSeverity,
  type ImportStatusPlanDto,
} from './csv-import';
import {
  fold,
  hasBadControlCharacters,
  lookup,
  parseEstimate,
  parseImportDate,
  parsePlainNumber,
  parsePriority,
  parseYesNo,
  shown,
  splitLabels,
} from './csv-import-values';
import {
  parseCustomFieldValue,
  type CustomFieldType,
  type CustomFieldValue,
} from './custom-fields';
import {
  ISSUE_PRIORITY_LABELS,
  MAX_HIERARCHY_DEPTH,
  MAX_ISSUE_LABELS,
  MAX_LABELS,
  MAX_SUBTASKS,
  MAX_ESTIMATE_HOURS,
  STARTING_CATEGORIES,
  parseIssueKey,
  type IssuePriority,
  type StatusCategory,
} from './issues';
import { resolveMoves, type RuleTransition } from './workflow';

/**
 * Phase 12B-2a. The dry run. It checks every row of a file against a saved mapping and the
 * workspace's rules and says exactly what would happen to each row. It is a PURE function: it
 * reads what it is given (`ImportRefs`, which the API gathers in a few batched queries) and
 * returns results. It saves nothing and calls nothing.
 *
 * The import job (the next phase) must run THIS function again on the same file just before it
 * creates anything, and import only when there are no errors. The rules it repeats from the
 * issue create path are listed in docs/decisions.md, "Phase 12B-2a".
 */

// ---------- What the caller must look up ----------

export type RefMember = {
  id: string;
  name: string;
  /** Their role may be given work (the same rule as assigning an issue). */
  canWork: boolean;
  /** They can open this project (a private project hides it from some people). */
  canSeeProject: boolean;
};

export type RefParent = {
  id: string;
  key: string;
  projectId: string;
  isEpic: boolean;
  /** Levels from the top down to and including this issue (an epic is 1). */
  depth: number;
  /** Its live children now. */
  children: number;
};

export type RefCustomField = {
  id: string;
  name: string;
  type: CustomFieldType;
  required: boolean;
  options: { id: string; label: string }[];
};

export type RefStatus = { id: string; name: string; category: StatusCategory; position: number };

export type ImportRefs = {
  project: {
    id: string;
    reviewRequired: boolean;
    testingRequired: boolean;
    allowDoneWithOpenChildren: boolean;
  };
  types: { id: string; name: string; isEpic: boolean }[];
  /** The default workflow's statuses, in order. */
  statuses: RefStatus[];
  transitions: RuleTransition[];
  /** By `fold(email)`. */
  members: Map<string, RefMember>;
  /** By `fold(name)`. */
  labels: Map<string, { id: string; name: string }>;
  /** How many labels the workspace has now. */
  labelCount: number;
  /** The live fields that apply to the project. */
  customFields: RefCustomField[];
  /** By upper-case issue key. Only the ones named in the file. */
  existingParents: Map<string, RefParent>;
  caller: {
    /** May create labels (owner, admin, manager, team lead). */
    canCreateLabels: boolean;
    /** May see who is in the workspace by email (owner and admin). Others get one general message. */
    seesPeople: boolean;
  };
};

export type ImportRowsInput = {
  headers: string[];
  /** The data rows. Row 2 of the file is `rows[0]`. */
  rows: string[][];
  mapping: ImportMapping;
  options: ImportOptions;
  refs: ImportRefs;
};

/** What the file mentions that the caller must look up, in batches, before validating. */
export type ImportLookups = { emails: string[]; labelNames: string[]; parentKeys: string[] };

const EMAIL_MAX = 254;
const looksLikeEmail = (v: string) => v.length <= EMAIL_MAX && v.includes('@');

export function collectLookups(
  rows: string[][],
  mapping: ImportMapping,
  options: ImportOptions,
  customFieldPersonColumns: number[] = [],
): ImportLookups {
  const emails = new Map<string, string>();
  const labels = new Map<string, string>();
  const keys = new Set<string>();
  const cell = (r: string[], c: number | undefined) => (c === undefined ? '' : (r[c] ?? '').trim());
  for (const r of rows) {
    for (const c of [mapping.assignee, mapping.reporter, ...customFieldPersonColumns]) {
      const v = cell(r, c);
      if (v !== '' && looksLikeEmail(v)) emails.set(fold(v), v);
    }
    for (const c of mapping.labels ?? []) {
      for (const name of splitLabels(cell(r, c), options.labelSeparator)) {
        if (name.length <= 40) labels.set(fold(name), name);
      }
    }
    if (options.existingParents) {
      const v = cell(r, mapping.parentRowId);
      const parsed = v === '' ? null : parseIssueKey(v);
      if (parsed) keys.add(`${parsed.projectKey}-${parsed.number}`);
    }
  }
  return { emails: [...emails.values()], labelNames: [...labels.values()], parentKeys: [...keys] };
}

// ---------- Status plans ----------

export type StatusPlan = {
  kind: ImportStatusPlanDto['kind'];
  start: RefStatus;
  landsIn: RefStatus;
  /** The statuses passed through after the start, ending at `landsIn`. */
  steps: RefStatus[];
};

/**
 * Where an issue asked to be in `target` would really end up. An issue can be created only in
 * Backlog or To Do. Any other status needs the existing single moves, step by step, starting
 * from To Do; a move that needs a reason (going back) is never used. When the project requires
 * review, Done also needs an approval, which nobody has given yet, so the issue stops one step
 * before it. Nothing is written: this only reports.
 */
export function planStatus(target: RefStatus, refs: ImportRefs): StatusPlan {
  const start =
    refs.statuses.find((s) => s.category === 'todo') ??
    refs.statuses.find((s) => s.category === 'backlog') ??
    target;
  if (STARTING_CATEGORIES.includes(target.category)) {
    return { kind: 'direct', start: target, landsIn: target, steps: [] };
  }
  const moves = resolveMoves(
    refs.statuses.map((s) => ({ id: s.id, category: s.category, position: s.position })),
    refs.transitions,
    { reviewRequired: refs.project.reviewRequired, testingRequired: refs.project.testingRequired },
  ).filter((m) => !m.requiresReason);
  const byId = new Map(refs.statuses.map((s) => [s.id, s]));
  const next = new Map<string, string[]>();
  for (const m of moves) next.set(m.fromStatusId, [...(next.get(m.fromStatusId) ?? []), m.toStatusId]);

  // Shortest path by breadth first search.
  const before = new Map<string, string | null>([[start.id, null]]);
  const queue = [start.id];
  for (let head = 0; head < queue.length && !before.has(target.id); head += 1) {
    for (const to of next.get(queue[head]!) ?? []) {
      if (!before.has(to)) {
        before.set(to, queue[head]!);
        queue.push(to);
      }
    }
  }
  if (!before.has(target.id)) return { kind: 'unreachable', start, landsIn: start, steps: [] };

  const path: RefStatus[] = [];
  for (let at: string | null | undefined = target.id; at; at = before.get(at)) {
    const s = byId.get(at);
    if (s) path.unshift(s);
  }
  if (target.category === 'done' && refs.project.reviewRequired) {
    const steps = path.slice(1, -1);
    return { kind: 'approval', start, landsIn: steps[steps.length - 1] ?? start, steps };
  }
  return { kind: 'steps', start, landsIn: target, steps: path.slice(1) };
}

// ---------- Results ----------

/** One row as it would be created. The import job reads these; the preview only counts them. */
export type ResolvedImportRow = {
  row: number;
  title: string;
  description: string | null;
  typeId: string | null;
  /** The status the file asks for. */
  statusId: string | null;
  /** The status the issue would end up in (see `planStatus`). */
  landsInStatusId: string | null;
  priority: IssuePriority;
  assigneeId: string | null;
  reporterId: string | null;
  labelIds: string[];
  /** Labels that do not exist yet and would be created. */
  newLabelNames: string[];
  startDate: string | null;
  dueDate: string | null;
  estimateHours: number | null;
  customFields: { fieldId: string; value: CustomFieldValue }[];
  /** The row's own id in the file, if the file has one. */
  fileId: string | null;
  /** The row's parent: another row of the file, or an issue that already exists. */
  parent: { kind: 'row'; row: number } | { kind: 'issue'; issueId: string; key: string } | null;
  hasErrors: boolean;
};

export type ImportValidation = {
  resolved: ResolvedImportRow[];
  /** Every row with a problem, by row number. The caller keeps as many as it can store. */
  problemRows: ImportRowProblemsDto[];
  summary: Omit<
    ImportPreviewSummaryDto,
    'revision' | 'checkedAt' | 'problemsTruncated' | 'keptProblemRows'
  >;
};

const FORMAT_HINT: Record<ImportDateFormat, string> = {
  iso: 'YYYY-MM-DD',
  dmy: 'DD/MM/YYYY',
  mdy: 'MM/DD/YYYY',
  ymd: 'YYYY/MM/DD',
  dmon: 'DD/Mon/YY, for example 31/Mar/25',
};

const list = (names: string[], max = 10) =>
  names.length > max ? `${names.slice(0, max).join(', ')} and ${names.length - max} more` : names.join(', ');

type Collector = {
  problems: ImportProblemDto[];
  codes: Set<string>;
  hasError: boolean;
};

// ---------- The dry run ----------

export function validateImport(input: ImportRowsInput): ImportValidation {
  const { headers, rows, mapping, options, refs } = input;
  const counts: Record<string, number> = {};
  const bump = (code: string) => {
    counts[code] = (counts[code] ?? 0) + 1;
  };
  const header = (c: number | undefined) =>
    c === undefined ? null : ((headers[c]?.trim() || null) ?? `Column ${c + 1}`);

  // ----- Mapping-level checks (one problem each, not one per row) -----
  const mappingProblems: ImportProblemDto[] = [];
  const mappingProblem = (
    code: string,
    severity: ImportSeverity,
    field: string | null,
    column: string | null,
    message: string,
  ) => {
    mappingProblems.push({ code, severity, field, column, message });
    bump(code);
  };

  const inFile = (c: number | undefined, field: string): number | undefined => {
    if (c === undefined) return undefined;
    if (c >= headers.length) {
      mappingProblem(
        'MAPPING_COLUMN_MISSING',
        'error',
        field,
        null,
        `The mapping uses column ${c + 1} for ${field}, but the file has only ${headers.length} columns`,
      );
      return undefined;
    }
    return c;
  };

  const col = {
    title: inFile(mapping.title, 'title'),
    description: inFile(mapping.description, 'description'),
    type: inFile(mapping.type, 'type'),
    status: inFile(mapping.status, 'status'),
    priority: inFile(mapping.priority, 'priority'),
    assignee: inFile(mapping.assignee, 'assignee'),
    reporter: inFile(mapping.reporter, 'reporter'),
    startDate: inFile(mapping.startDate, 'startDate'),
    dueDate: inFile(mapping.dueDate, 'dueDate'),
    estimate: inFile(mapping.estimate, 'estimate'),
    rowId: inFile(mapping.rowId, 'rowId'),
    parentRowId: inFile(mapping.parentRowId, 'parentRowId'),
  };
  const labelColumns = (mapping.labels ?? [])
    .map((c) => inFile(c, 'labels'))
    .filter((c): c is number => c !== undefined);

  const fieldsByName = new Map(refs.customFields.map((f) => [fold(f.name), f]));
  const customColumns: { def: RefCustomField; column: number }[] = [];
  for (const entry of mapping.customFields ?? []) {
    const def = fieldsByName.get(fold(entry.name));
    const c = inFile(entry.column, entry.name);
    if (!def) {
      mappingProblem(
        'CUSTOM_FIELD_UNKNOWN',
        'error',
        `customFields.${entry.name}`,
        header(c ?? entry.column),
        `No custom field named “${entry.name}” applies to this project`,
      );
    } else if (c !== undefined) {
      customColumns.push({ def, column: c });
    }
  }
  const mappedFieldIds = new Set(customColumns.map((c) => c.def.id));
  for (const def of refs.customFields) {
    if (def.required && !mappedFieldIds.has(def.id)) {
      mappingProblem(
        'CUSTOM_FIELD_REQUIRED',
        'error',
        `customFields.${def.name}`,
        null,
        `${def.name} is required for issues in this project. Map a column to it`,
      );
    }
  }
  if (options.createMissingLabels && !refs.caller.canCreateLabels) {
    mappingProblem(
      'LABEL_CREATE_NOT_ALLOWED',
      'warning',
      'labels',
      null,
      'You cannot create labels, so labels that do not exist yet will be skipped',
    );
  }

  const typeNames = refs.types.map((t) => t.name);
  const statusNames = refs.statuses.map((s) => s.name);
  const typesByName = new Map(refs.types.map((t) => [fold(t.name), t]));
  const statusesByName = new Map(refs.statuses.map((s) => [fold(s.name), s]));
  const defaultType = refs.types[0] ?? null;
  const defaultStatus =
    refs.statuses.find((s) => s.category === 'backlog') ?? refs.statuses[0] ?? null;
  const plans = new Map<string, StatusPlan>();
  const planOf = (s: RefStatus) => {
    let p = plans.get(s.id);
    if (!p) {
      p = planStatus(s, refs);
      plans.set(s.id, p);
    }
    return p;
  };
  const planRows = new Map<string, number>();

  // ----- Rows -----
  const resolved: ResolvedImportRow[] = [];
  const collectors = new Map<number, Collector>();
  const rowOf = (row: number) => {
    let c = collectors.get(row);
    if (!c) {
      c = { problems: [], codes: new Set(), hasError: false };
      collectors.set(row, c);
    }
    return c;
  };
  const add = (
    row: number,
    code: string,
    severity: ImportSeverity,
    field: string | null,
    column: number | undefined,
    message: string,
  ) => {
    const c = rowOf(row);
    if (!c.codes.has(code)) {
      c.codes.add(code);
      bump(code);
    }
    if (severity === 'error') c.hasError = true;
    if (c.problems.length < IMPORT_MAX_PROBLEMS_PER_ROW) {
      c.problems.push({ code, severity, field, column: header(column), message });
    }
  };

  const titles = new Map<number, string>();
  const labelsToCreate = new Map<string, string>();
  const fileIds = new Map<string, number>(); // file id -> index in `resolved`
  const parentRefs: { index: number; ref: string }[] = [];
  let emptyRows = 0;

  const person = (
    value: string,
    kind: 'assignee' | 'reporter',
    row: number,
    column: number | undefined,
  ): string | null => {
    const label = kind === 'assignee' ? 'Assignee' : 'Reporter';
    const upper = kind === 'assignee' ? 'ASSIGNEE' : 'REPORTER';
    if (!looksLikeEmail(value)) {
      add(
        row,
        `${upper}_NOT_EMAIL`,
        'error',
        kind,
        column,
        `${label} “${shown(value)}” is not an email address. Use the person’s work email`,
      );
      return null;
    }
    const general = () =>
      add(
        row,
        `${upper}_UNAVAILABLE`,
        'error',
        kind,
        column,
        `${label} “${shown(value)}” cannot be matched to a person who can ${kind === 'assignee' ? 'work on' : 'report in'} this project`,
      );
    const m = refs.members.get(fold(value));
    if (!m) {
      if (refs.caller.seesPeople) {
        add(row, `${upper}_UNKNOWN`, 'error', kind, column, `${label} “${shown(value)}” is not a member of this workspace`);
      } else general();
      return null;
    }
    if (!m.canWork) {
      if (refs.caller.seesPeople) {
        add(
          row,
          `${upper}_READ_ONLY`,
          'error',
          kind,
          column,
          `${m.name} has read-only access and cannot ${kind === 'assignee' ? 'be assigned work' : 'be the reporter'}`,
        );
      } else general();
      return null;
    }
    if (!m.canSeeProject) {
      if (refs.caller.seesPeople) {
        add(row, `${upper}_CANNOT_SEE_PROJECT`, 'error', kind, column, `${m.name} cannot see this private project. Add them to it first`);
      } else general();
      return null;
    }
    return m.id;
  };

  for (let i = 0; i < rows.length; i += 1) {
    const cells = rows[i]!;
    const row = i + 2;
    const at = (c: number | undefined) => (c === undefined ? '' : (cells[c] ?? '').trim());

    if (cells.every((c) => c.trim() === '')) {
      emptyRows += 1;
      continue;
    }
    if (cells.length !== headers.length) {
      add(
        row,
        'ROW_RAGGED',
        'error',
        null,
        undefined,
        `Row ${row} has ${cells.length} ${cells.length === 1 ? 'value' : 'values'} but the header has ${headers.length}. Check for a missing or extra separator, or an unclosed quote`,
      );
      titles.set(row, shown(at(col.title), 80));
      resolved.push(emptyResolved(row, true));
      continue;
    }

    const out: ResolvedImportRow = emptyResolved(row, false);
    const title = at(col.title);
    titles.set(row, shown(title, 80));
    out.title = title;
    if (title === '') {
      add(row, 'TITLE_MISSING', 'error', 'title', col.title, 'The title is empty');
    } else if (title.includes('\n') || title.includes('\r') || hasBadControlCharacters(title)) {
      add(row, 'TITLE_INVALID', 'error', 'title', col.title, 'The title must be one line of plain text');
    } else if (title.length < 2) {
      add(row, 'TITLE_TOO_SHORT', 'error', 'title', col.title, 'The title needs at least 2 characters');
    } else if (title.length > 200) {
      add(
        row,
        'TITLE_TOO_LONG',
        'error',
        'title',
        col.title,
        `The title has ${title.length.toLocaleString('en-US')} characters; the most allowed is 200`,
      );
    }

    const description = at(col.description);
    if (description !== '') {
      if (description.length > 10_000) {
        add(row, 'DESCRIPTION_TOO_LONG', 'error', 'description', col.description, `The description has ${description.length.toLocaleString('en-US')} characters; the most allowed is 10,000`);
      } else if (hasBadControlCharacters(description)) {
        add(row, 'DESCRIPTION_INVALID', 'error', 'description', col.description, 'The description contains control characters that cannot be stored');
      } else out.description = description;
    }

    // Type
    const typeText = at(col.type);
    if (typeText === '') {
      out.typeId = defaultType?.id ?? null;
      if (!defaultType) add(row, 'TYPE_UNKNOWN', 'error', 'type', col.type, 'This workspace has no issue types');
    } else {
      const named = lookup(options.valueMaps.type, fold(typeText)) ?? typeText;
      const t = typesByName.get(fold(named));
      if (t) out.typeId = t.id;
      else {
        add(row, 'TYPE_UNKNOWN', 'error', 'type', col.type, `Issue type “${shown(typeText)}” does not exist. Use one of: ${list(typeNames)}`);
      }
    }

    // Priority
    const priorityText = at(col.priority);
    if (priorityText !== '') {
      const p = parsePriority(priorityText, options.valueMaps.priority);
      if (p) out.priority = p;
      else {
        add(
          row,
          'PRIORITY_UNKNOWN',
          'error',
          'priority',
          col.priority,
          `Priority “${shown(priorityText)}” is not one of ${Object.values(ISSUE_PRIORITY_LABELS).join(', ')}`,
        );
      }
    }

    // Status
    const statusText = at(col.status);
    let status: RefStatus | null = defaultStatus;
    if (statusText !== '') {
      const named = lookup(options.valueMaps.status, fold(statusText)) ?? statusText;
      status = statusesByName.get(fold(named)) ?? null;
      if (!status) {
        add(row, 'STATUS_UNKNOWN', 'error', 'status', col.status, `Status “${shown(statusText)}” does not exist in this workflow. Use one of: ${list(statusNames)}`);
      }
    }
    if (status) {
      out.statusId = status.id;
      const plan = planOf(status);
      out.landsInStatusId = plan.landsIn.id;
      if (plan.kind !== 'direct') {
        planRows.set(status.id, (planRows.get(status.id) ?? 0) + 1);
        const route = plan.steps.map((s) => s.name).join(' → ');
        if (plan.kind === 'steps') {
          add(row, 'STATUS_VIA_STEPS', 'warning', 'status', col.status, `“${status.name}” cannot be set when an issue is created. It would start in ${plan.start.name} and move step by step: ${route}`);
        } else if (plan.kind === 'approval') {
          add(row, 'STATUS_NEEDS_APPROVAL', 'warning', 'status', col.status, `“${status.name}” needs an approval, because this project requires review. The issue would start in ${plan.start.name}, move step by step${route ? ` (${route})` : ''} and end in ${plan.landsIn.name} until someone approves it`);
        } else {
          add(row, 'STATUS_UNREACHABLE', 'warning', 'status', col.status, `“${status.name}” cannot be reached from ${plan.start.name} in this workflow. The issue would stay in ${plan.start.name}`);
        }
      }
    }

    // People
    const assigneeText = at(col.assignee);
    if (assigneeText !== '') out.assigneeId = person(assigneeText, 'assignee', row, col.assignee);
    const reporterText = at(col.reporter);
    if (reporterText !== '') out.reporterId = person(reporterText, 'reporter', row, col.reporter);

    // Dates
    const dateOf = (text: string, field: 'startDate' | 'dueDate', column: number | undefined) => {
      if (text === '') return null;
      const d = parseImportDate(text, options.dateFormat);
      if (!d) {
        add(row, 'DATE_INVALID', 'error', field, column, `${field === 'startDate' ? 'Start' : 'Due'} date “${shown(text)}” is not a date in the format ${FORMAT_HINT[options.dateFormat]}`);
      }
      return d;
    };
    out.startDate = dateOf(at(col.startDate), 'startDate', col.startDate);
    out.dueDate = dateOf(at(col.dueDate), 'dueDate', col.dueDate);
    if (out.startDate && out.dueDate && out.dueDate < out.startDate) {
      add(row, 'DUE_BEFORE_START', 'error', 'dueDate', col.dueDate, `The due date (${out.dueDate}) is before the start date (${out.startDate})`);
    }

    // Estimate
    const estimateText = at(col.estimate);
    if (estimateText !== '') {
      const e = parseEstimate(estimateText, options.estimateUnit);
      if (e.ok) out.estimateHours = e.hours;
      else if (e.reason === 'negative') add(row, 'ESTIMATE_NEGATIVE', 'error', 'estimate', col.estimate, 'The estimate cannot be negative');
      else if (e.reason === 'range') add(row, 'ESTIMATE_RANGE', 'error', 'estimate', col.estimate, `The estimate “${shown(estimateText)}” is more than the ${MAX_ESTIMATE_HOURS.toLocaleString('en-US')} hours an issue can have`);
      else add(row, 'ESTIMATE_INVALID', 'error', 'estimate', col.estimate, `The estimate “${shown(estimateText)}” is not a number of ${options.estimateUnit}`);
    }

    // Labels
    const names: string[] = [];
    const seenLabels = new Set<string>();
    for (const c of labelColumns) {
      for (const name of splitLabels(at(c), options.labelSeparator)) {
        if (!seenLabels.has(fold(name))) {
          seenLabels.add(fold(name));
          names.push(name);
        }
      }
    }
    if (names.length > MAX_ISSUE_LABELS) {
      add(row, 'LABELS_TOO_MANY', 'error', 'labels', labelColumns[0], `The row has ${names.length} labels; an issue can have at most ${MAX_ISSUE_LABELS}`);
    }
    for (const name of names) {
      if (name.length > 40) {
        add(row, 'LABEL_TOO_LONG', 'error', 'labels', labelColumns[0], `The label “${shown(name)}” is longer than 40 characters`);
        continue;
      }
      const known = refs.labels.get(fold(name));
      if (known) out.labelIds.push(known.id);
      else if (options.createMissingLabels && refs.caller.canCreateLabels) {
        out.newLabelNames.push(name);
        if (!labelsToCreate.has(fold(name))) labelsToCreate.set(fold(name), name);
      } else {
        add(row, 'LABEL_UNKNOWN', 'warning', 'labels', labelColumns[0], `The label “${shown(name)}” does not exist and would be skipped`);
      }
    }

    // Custom fields
    for (const { def, column } of customColumns) {
      const raw = at(column);
      const fieldKey = `customFields.${def.name}`;
      if (raw === '') {
        if (def.required) add(row, 'CUSTOM_FIELD_REQUIRED', 'error', fieldKey, column, `${def.name} is required but this row has no value`);
        continue;
      }
      const result = customValue(def, raw, options, refs);
      if (result.ok) {
        if (result.value !== null) out.customFields.push({ fieldId: def.id, value: result.value });
      } else {
        add(row, result.code, 'error', fieldKey, column, `${def.name}: ${result.message}`);
      }
    }

    // Ids for the hierarchy
    const fileId = at(col.rowId);
    if (fileId !== '') {
      out.fileId = fileId;
      const first = fileIds.get(fileId);
      if (first !== undefined) {
        add(row, 'ROW_ID_DUPLICATE', 'error', 'rowId', col.rowId, `Row id “${shown(fileId)}” is already used by row ${resolved[first]!.row}`);
      } else fileIds.set(fileId, resolved.length);
    }
    const parentRef = at(col.parentRowId);
    if (parentRef !== '') parentRefs.push({ index: resolved.length, ref: parentRef });

    out.hasErrors = rowOf(row).hasError;
    resolved.push(out);
  }

  // ----- Hierarchy -----
  const n = resolved.length;
  const parentOf = new Array<number>(n).fill(-1);
  const baseDepth = new Array<number>(n).fill(0);
  const existingOf = new Map<number, RefParent>();
  const siblings = new Map<string, number>();
  for (const { index, ref } of parentRefs) {
    const r = resolved[index]!;
    const rowNo = r.row;
    const parentIndex = fileIds.get(ref);
    if (parentIndex !== undefined) {
      parentOf[index] = parentIndex;
      r.parent = { kind: 'row', row: resolved[parentIndex]!.row };
      continue;
    }
    const parsed = options.existingParents ? parseIssueKey(ref) : null;
    if (!parsed) {
      add(rowNo, 'PARENT_NOT_FOUND', 'error', 'parentRowId', col.parentRowId, `Parent id “${shown(ref)}” does not exist in the file`);
      continue;
    }
    const key = `${parsed.projectKey}-${parsed.number}`;
    const existing = refs.existingParents.get(key);
    if (!existing) {
      add(rowNo, 'PARENT_NOT_FOUND', 'error', 'parentRowId', col.parentRowId, `Parent “${shown(ref)}” is not in the file, and no issue with that key was found in this workspace`);
    } else if (existing.projectId !== refs.project.id) {
      add(rowNo, 'PARENT_OTHER_PROJECT', 'error', 'parentRowId', col.parentRowId, `Parent “${existing.key}” is in another project. A child issue belongs to its parent’s project`);
    } else {
      existingOf.set(index, existing);
      baseDepth[index] = existing.depth;
      r.parent = { kind: 'issue', issueId: existing.id, key: existing.key };
    }
  }

  // Walk every chain once: loops and depth.
  const state = new Int8Array(n);
  const depth = new Int32Array(n);
  const loopMembers = new Set<number>();
  const loops: number[][] = [];
  for (let s = 0; s < n; s += 1) {
    if (state[s] !== 0) continue;
    const path: number[] = [];
    let cur = s;
    while (cur !== -1 && state[cur] === 0) {
      state[cur] = 1;
      path.push(cur);
      cur = parentOf[cur]!;
    }
    let cycleAt = -1;
    if (cur !== -1 && state[cur] === 1) {
      cycleAt = path.indexOf(cur);
      const members = path.slice(cycleAt);
      loops.push(members);
      for (const m of members) loopMembers.add(m);
    }
    for (let k = path.length - 1; k >= 0; k -= 1) {
      const node = path[k]!;
      let up: number;
      if (k < path.length - 1) up = depth[path[k + 1]!]!;
      else if (cur === -1) up = baseDepth[node]!;
      else if (state[cur] === 2) up = depth[cur]!;
      else up = -1;
      depth[node] = up === -1 ? -1 : up + 1;
    }
    for (const node of path) state[node] = 2;
  }
  for (const members of loops) {
    const rowsInLoop = members.map((m) => resolved[m]!.row).sort((a, b) => a - b);
    for (const m of members) {
      add(
        resolved[m]!.row,
        'PARENT_LOOP',
        'error',
        'parentRowId',
        col.parentRowId,
        members.length === 1
          ? `Row ${resolved[m]!.row} is its own parent`
          : `Rows ${list(rowsInLoop.map(String))} are each other’s parents. A parent cannot sit under its own child`,
      );
    }
  }
  let deepest = 0;
  let withParent = 0;
  for (let i = 0; i < n; i += 1) {
    const r = resolved[i]!;
    if (r.parent) withParent += 1;
    const d = depth[i]!;
    if (d === -1 && !loopMembers.has(i)) {
      add(r.row, 'PARENT_LOOP', 'error', 'parentRowId', col.parentRowId, 'This row sits under a parent that is part of a loop');
    } else if (d > MAX_HIERARCHY_DEPTH) {
      add(r.row, 'HIERARCHY_TOO_DEEP', 'error', 'parentRowId', col.parentRowId, `This row would be nested ${d} levels deep. Issues can be nested ${MAX_HIERARCHY_DEPTH} levels: an epic, its stories or tasks, and their subtasks`);
    }
    if (d > deepest) deepest = d;
    if (r.parent && r.typeId && refs.types.find((t) => t.id === r.typeId)?.isEpic) {
      add(r.row, 'EPIC_HAS_PARENT', 'error', 'type', col.type, 'An epic sits at the top level and cannot have a parent');
    }
    if (r.parent) {
      const key = r.parent.kind === 'row' ? `r:${r.parent.row}` : `i:${r.parent.issueId}`;
      const count = (siblings.get(key) ?? (existingOf.get(i)?.children ?? 0)) + 1;
      siblings.set(key, count);
      if (count > MAX_SUBTASKS) {
        add(r.row, 'SUBTASK_LIMIT', 'error', 'parentRowId', col.parentRowId, `The parent would have more than ${MAX_SUBTASKS} children`);
      }
    }
  }

  // A parent that would be Done while its children are not.
  if (!refs.project.allowDoneWithOpenChildren) {
    const statusLookup = new Map(refs.statuses.map((s) => [s.id, s]));
    const open = new Map<number, number>();
    for (const r of resolved) {
      if (r.parent?.kind !== 'row') continue;
      const landing = r.landsInStatusId ? statusLookup.get(r.landsInStatusId) : undefined;
      if (landing && landing.category !== 'done') {
        open.set(r.parent.row, (open.get(r.parent.row) ?? 0) + 1);
      }
    }
    for (const r of resolved) {
      const landing = r.landsInStatusId ? statusLookup.get(r.landsInStatusId) : undefined;
      const openChildren = open.get(r.row) ?? 0;
      if (landing?.category === 'done' && openChildren > 0) {
        add(r.row, 'STATUS_OPEN_CHILDREN', 'warning', 'status', col.status, `This row would be Done while ${openChildren} of its children are not. An issue cannot be Done while it has open children`);
      }
    }
  }
  for (const r of resolved) r.hasErrors = collectors.get(r.row)?.hasError ?? false;

  // ----- Labels that would be created -----
  if (labelsToCreate.size > 0 && refs.labelCount + labelsToCreate.size > MAX_LABELS) {
    mappingProblem(
      'LABEL_LIMIT',
      'error',
      'labels',
      null,
      `The file would create ${labelsToCreate.size} labels, but a workspace can have at most ${MAX_LABELS} and this one has ${refs.labelCount}`,
    );
  }

  // ----- Summary -----
  const problemRows: ImportRowProblemsDto[] = [];
  let rowsWithErrors = 0;
  let rowsWithWarnings = 0;
  for (const [row, c] of [...collectors.entries()].sort((a, b) => a[0] - b[0])) {
    if (c.problems.length === 0) continue;
    if (c.hasError) rowsWithErrors += 1;
    else rowsWithWarnings += 1;
    problemRows.push({ row, title: titles.get(row) || null, problems: c.problems });
  }
  const statusById = new Map(refs.statuses.map((s) => [s.id, s]));
  const statusPlans: ImportStatusPlanDto[] = [...planRows.entries()]
    .flatMap(([id, rowsCount]) => {
      const s = statusById.get(id);
      const p = plans.get(id);
      return s && p
        ? [
            {
              position: s.position,
              plan: {
                status: { id: s.id, name: s.name },
                rows: rowsCount,
                landsIn: { id: p.landsIn.id, name: p.landsIn.name },
                kind: p.kind,
                steps: p.steps.map((x) => x.name),
              } satisfies ImportStatusPlanDto,
            },
          ]
        : [];
    })
    .sort((a, b) => a.position - b.position)
    .map((x) => x.plan);

  const totalRows = resolved.length;
  const mappingErrors = mappingProblems.some((p) => p.severity === 'error');
  return {
    resolved,
    problemRows,
    summary: {
      totalRows,
      emptyRows,
      rowsWithErrors,
      rowsWithWarnings,
      rowsClean: totalRows - rowsWithErrors - rowsWithWarnings,
      canImport: totalRows > 0 && rowsWithErrors === 0 && !mappingErrors,
      counts,
      mappingProblems,
      labelsToCreate: [...labelsToCreate.values()].sort((a, b) => a.localeCompare(b)).slice(0, MAX_LABELS),
      statusPlans,
      hierarchy: { rowsWithParent: withParent, deepest },
    },
  };
}

function emptyResolved(row: number, hasErrors: boolean): ResolvedImportRow {
  return {
    row,
    title: '',
    description: null,
    typeId: null,
    statusId: null,
    landsInStatusId: null,
    priority: 'medium',
    assigneeId: null,
    reporterId: null,
    labelIds: [],
    newLabelNames: [],
    startDate: null,
    dueDate: null,
    estimateHours: null,
    customFields: [],
    fileId: null,
    parent: null,
    hasErrors,
  };
}

type CustomResult =
  | { ok: true; value: CustomFieldValue | null }
  | { ok: false; code: string; message: string };

/** One custom field value from its text, by the field's type. */
function customValue(
  def: RefCustomField,
  raw: string,
  options: ImportOptions,
  refs: ImportRefs,
): CustomResult {
  const bad = (message: string, code = 'CUSTOM_FIELD_INVALID'): CustomResult => ({ ok: false, code, message });
  const finish = (type: CustomFieldType, value: unknown, optionIds?: Set<string>): CustomResult => {
    const parsed = parseCustomFieldValue(type, value, optionIds);
    return parsed.ok ? { ok: true, value: parsed.value } : bad(parsed.message);
  };
  switch (def.type) {
    case 'text':
    case 'link':
      return finish(def.type, raw);
    case 'number': {
      const n = parsePlainNumber(raw);
      return n === null ? bad(`“${shown(raw)}” is not a number`) : finish('number', n);
    }
    case 'date': {
      const d = parseImportDate(raw, options.dateFormat);
      return d ? finish('date', d) : bad(`“${shown(raw)}” is not a date in the format ${FORMAT_HINT[options.dateFormat]}`);
    }
    case 'checkbox': {
      const b = parseYesNo(raw);
      return b === null ? bad(`“${shown(raw)}” is not yes or no`) : finish('checkbox', b);
    }
    case 'person': {
      const m = looksLikeEmail(raw) ? refs.members.get(fold(raw)) : undefined;
      return m
        ? finish('person', m.id)
        : bad(
            refs.caller.seesPeople
              ? `“${shown(raw)}” is not a member of this workspace`
              : `“${shown(raw)}” cannot be matched to a person`,
          );
    }
    case 'single_select': {
      const option = def.options.find((o) => fold(o.label) === fold(raw));
      return option
        ? finish('single_select', option.id, new Set([option.id]))
        : bad(`“${shown(raw)}” is not one of the options (${list(def.options.map((o) => o.label))})`, 'CUSTOM_FIELD_OPTION');
    }
    case 'multi_select': {
      const pieces = splitLabels(raw, options.labelSeparator);
      const ids: string[] = [];
      for (const p of pieces) {
        const option = def.options.find((o) => fold(o.label) === fold(p));
        if (!option) {
          return bad(`“${shown(p)}” is not one of the options (${list(def.options.map((o) => o.label))})`, 'CUSTOM_FIELD_OPTION');
        }
        ids.push(option.id);
      }
      return finish('multi_select', ids, new Set(ids));
    }
  }
}

/** The text that separates labels in a cell, for messages. */
export const labelSeparatorChar = (o: ImportOptions) => IMPORT_LABEL_SEPARATOR_CHARS[o.labelSeparator];
