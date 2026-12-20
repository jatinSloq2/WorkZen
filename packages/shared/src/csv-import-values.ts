import { MAX_ESTIMATE_HOURS, type IssuePriority } from './issues';
import {
  IMPORT_LABEL_SEPARATOR_CHARS,
  type ImportDateFormat,
  type ImportEstimateUnit,
  type ImportLabelSeparator,
} from './csv-import';

/**
 * Phase 12B-2a. Turns the text of one CSV cell into a value. Pure and bounded: every function
 * refuses text longer than it could possibly mean before it looks at it, and the few regular
 * expressions are anchored and have no nested repetition, so none can run long.
 */

/** Compares names the way the database does for names: ignoring case and accents. */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim()
    .toLowerCase();
}

// ---------- Dates ----------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MAX_DATE_TEXT = 40;
const MIN_YEAR = 1900;
const MAX_YEAR = 2100;

const ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].{0,30})?$/;
const YMD = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?:[T ].{0,30})?$/;
const DMY_OR_MDY = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?:[T ].{0,30})?$/;
const DMON = /^(\d{1,2})[ /.-]([A-Za-z]{3,9})[ /.-](\d{4}|\d{2})(?:[T ,].{0,30})?$/;

function fullYear(text: string): number {
  const n = Number(text);
  if (text.length === 4) return n;
  return n < 70 ? 2000 + n : 1900 + n;
}

function build(year: number, month: number, day: number): string | null {
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return d.toISOString().slice(0, 10);
}

/** A date as "YYYY-MM-DD", or null when the text is not a real date in this format. A time after the date is ignored. */
export function parseImportDate(text: string, format: ImportDateFormat): string | null {
  const t = text.trim();
  if (t.length === 0 || t.length > MAX_DATE_TEXT) return null;
  if (format === 'iso') {
    const m = ISO.exec(t);
    return m ? build(Number(m[1]), Number(m[2]), Number(m[3])) : null;
  }
  if (format === 'ymd') {
    const m = YMD.exec(t);
    return m ? build(Number(m[1]), Number(m[2]), Number(m[3])) : null;
  }
  if (format === 'dmy' || format === 'mdy') {
    const m = DMY_OR_MDY.exec(t);
    if (!m) return null;
    const first = Number(m[1]);
    const second = Number(m[2]);
    const year = fullYear(m[3]!);
    return format === 'dmy' ? build(year, second, first) : build(year, first, second);
  }
  const m = DMON.exec(t);
  if (!m) return null;
  const month = MONTHS.indexOf(m[2]!.slice(0, 3).toLowerCase()) + 1;
  return month === 0 ? null : build(fullYear(m[3]!), month, Number(m[1]));
}

// ---------- Numbers ----------

const ESTIMATE = /^(\d{1,12})(?:[.,](\d{1,6}))?$/;
const NUMBER = /^-?\d{1,12}(?:\.\d{1,6})?$/;

export type EstimateResult =
  | { ok: true; hours: number }
  | { ok: false; reason: 'number' | 'negative' | 'range' };

const PER_HOUR: Record<ImportEstimateUnit, number> = { hours: 1, minutes: 60, seconds: 3600 };

/** An estimate in the file's unit, as hours with at most two decimals (the rule an issue has). */
export function parseEstimate(text: string, unit: ImportEstimateUnit): EstimateResult {
  const t = text.trim();
  if (t.startsWith('-') && ESTIMATE.test(t.slice(1))) return { ok: false, reason: 'negative' };
  const m = ESTIMATE.exec(t);
  if (!m) return { ok: false, reason: 'number' };
  const value = Number(`${m[1]}.${m[2] ?? '0'}`);
  const hours = Math.round((value / PER_HOUR[unit]) * 100) / 100;
  if (hours > MAX_ESTIMATE_HOURS) return { ok: false, reason: 'range' };
  return { ok: true, hours };
}

/** A plain number for a custom field, or null. */
export function parsePlainNumber(text: string): number | null {
  const t = text.trim();
  if (!NUMBER.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const YES = new Set(['yes', 'y', 'true', 't', '1', 'checked', 'x']);
const NO = new Set(['no', 'n', 'false', 'f', '0', 'unchecked']);
/** Yes or no from the usual spellings, or null. */
export function parseYesNo(text: string): boolean | null {
  const t = text.trim().toLowerCase();
  if (YES.has(t)) return true;
  if (NO.has(t)) return false;
  return null;
}

// ---------- Words ----------

/** What the usual tools call a priority, in this workspace's four levels. */
export const PRIORITY_ALIASES: Record<string, IssuePriority> = {
  lowest: 'low',
  trivial: 'low',
  minor: 'low',
  low: 'low',
  medium: 'medium',
  normal: 'medium',
  moderate: 'medium',
  high: 'high',
  major: 'high',
  highest: 'urgent',
  urgent: 'urgent',
  critical: 'urgent',
  blocker: 'urgent',
};

export function parsePriority(text: string, mapped?: Record<string, string>): IssuePriority | null {
  let key = fold(text);
  const viaMap = mapped ? lookup(mapped, key) : undefined;
  if (viaMap) key = fold(viaMap);
  return PRIORITY_ALIASES[key] ?? null;
}

/** The value of `key` in a map whose keys are compared with `fold`. */
export function lookup(map: Record<string, string>, key: string): string | undefined {
  for (const k of Object.keys(map)) {
    if (fold(k) === key) return map[k];
  }
  return undefined;
}

/** Splits a labels cell. Empty pieces and repeats (any case) are dropped. */
export function splitLabels(text: string, separator: ImportLabelSeparator): string[] {
  const char = IMPORT_LABEL_SEPARATOR_CHARS[separator];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const piece of text.split(char)) {
    const name = piece.trim();
    if (name === '') continue;
    const key = fold(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/** A cell as shown in a message: trimmed, one line, shortened. */
export function shown(text: string, max = 60): string {
  const flat = text.slice(0, max * 4).replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** True when a text holds a control character a database or a person should not receive (tab and line breaks are fine). */
export function hasBadControlCharacters(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) return true;
    if (code === 0x7f) return true;
  }
  return false;
}
