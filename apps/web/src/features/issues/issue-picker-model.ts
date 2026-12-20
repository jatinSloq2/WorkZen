import { parseIssueKey } from '@work/shared';

/**
 * The parts of the issue picker that need no screen: which results to show, how the arrow keys
 * move through them, and when typed text counts as an issue key. Kept apart so a test can check
 * them without a browser.
 */

export type PickedIssue = { id: string; key: string; title: string };

/** How many suggestions the picker asks the search for. */
export const PICKER_RESULTS = 8;

/** Typed text that is a whole issue key ("WEB-12"). Enter then opens that issue directly. */
export const typedKey = (text: string): string | null => {
  const t = text.trim();
  return parseIssueKey(t) ? t : null;
};

/** The suggestions without the issues that are already chosen or must not be offered. */
export const offered = <T extends { id: string }>(results: readonly T[], excludeIds: readonly string[]): T[] =>
  results.filter((r) => !excludeIds.includes(r.id));

/** Arrow keys move the highlight and wrap around. -1 means nothing is highlighted. */
export function moveHighlight(current: number, key: 'ArrowDown' | 'ArrowUp', count: number): number {
  if (count <= 0) return -1;
  if (key === 'ArrowDown') return current < 0 || current >= count - 1 ? 0 : current + 1;
  return current <= 0 ? count - 1 : current - 1;
}

/** The query the picker sends to the issue list. Same visibility as every issue read. */
export const pickerQuery = (text: string, projectId?: string) => ({
  q: text.trim(),
  pageSize: PICKER_RESULTS,
  ...(projectId ? { projectId } : {}),
});
