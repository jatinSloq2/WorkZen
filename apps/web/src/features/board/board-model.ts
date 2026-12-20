import {
  ISSUE_PRIORITIES,
  isEpicType,
  type IssueStatusDto,
  type IssueSummaryDto,
} from '@work/shared';
import { messageOf, ReasonCancelled, runWithReason, type AskReason } from '@/features/issues/reason';
import { ApiError } from '@/lib/api-client';

/**
 * Everything the board decides without touching the screen: which cards sit in which column, how
 * the swimlanes are built, how a move is tried and taken back, and where the keyboard focus goes.
 * Kept free of React so it can be tested on its own.
 */

export type Card = IssueSummaryDto;

export const PRIORITY_RANK = Object.fromEntries(ISSUE_PRIORITIES.map((p, i) => [p, i])) as Record<
  Card['priority'],
  number
>;

/** Epics are containers, shown through the epic filter and lanes, not as cards. */
export const boardCards = (cards: Card[]) => cards.filter((c) => !isEpicType(c.type));

/** Most urgent first, then oldest number first, so a column keeps a steady order. */
const byUrgency = (a: Card, b: Card) =>
  PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority] || a.number - b.number;

/** The cards of each status, in column order. A status with no cards gets an empty list. */
export function columnsOf(cards: Card[], statuses: { id: string }[]): Record<string, Card[]> {
  const columns: Record<string, Card[]> = Object.fromEntries(statuses.map((s) => [s.id, []]));
  for (const card of [...cards].sort(byUrgency)) columns[card.status.id]?.push(card);
  return columns;
}

export type LaneMode = 'none' | 'assignee' | 'epic';
export type Lane = { id: string; label: string; cards: Card[] };

/** Swimlanes. Named lanes come first, A to Z; the "nobody" lane is last. */
export function lanesOf(cards: Card[], mode: LaneMode): Lane[] {
  if (mode === 'none') return [{ id: 'all', label: 'All issues', cards }];
  const lanes = new Map<string, Lane>();
  const emptyId = mode === 'assignee' ? 'unassigned' : 'no-epic';
  const emptyLabel = mode === 'assignee' ? 'Unassigned' : 'No epic';
  for (const card of cards) {
    const who = mode === 'assignee' ? card.assignee : card.epic;
    const id = who ? who.id : emptyId;
    const label = who
      ? 'key' in who
        ? `${who.key} · ${who.title}`
        : who.name
      : emptyLabel;
    const lane = lanes.get(id) ?? { id, label, cards: [] };
    lane.cards.push(card);
    lanes.set(id, lane);
  }
  return [...lanes.values()].sort((a, b) =>
    a.id === emptyId ? 1 : b.id === emptyId ? -1 : a.label.localeCompare(b.label),
  );
}

/** The same cards with one card shown in another status. Used for the optimistic move. */
export const withStatus = (cards: Card[], cardId: string, status: IssueStatusDto): Card[] =>
  cards.map((c) => (c.id === cardId ? { ...c, status } : c));

/** The server answers a forward move of a blocked issue with 409 ISSUE_BLOCKED and says why. */
export const ISSUE_BLOCKED = 'ISSUE_BLOCKED';
export const isBlockedRefusal = (err: unknown) => err instanceof ApiError && err.code === ISSUE_BLOCKED;

export type MoveOutcome = 'moved' | 'unchanged' | 'refused' | 'cancelled';
/** `blocked` is set when the server refused because the issue has an open blocker (ISSUE_BLOCKED). */
export type MoveResult = { outcome: MoveOutcome; message?: string; blocked?: true };

/**
 * Tries to move a card. The card is shown in its new column at once (`apply`). If the server
 * wants a reason, `ask` opens the shared dialog and the move is sent again with it. If the server
 * refuses, or the person cancels, the old cards are put back with `apply` and the reason comes
 * back in `message`. The server stays the authority: nothing here decides if a move is valid.
 */
export async function performMove(args: {
  cards: Card[];
  cardId: string;
  to: IssueStatusDto;
  apply: (cards: Card[]) => void;
  send: (reason?: string) => Promise<unknown>;
  ask: AskReason;
}): Promise<MoveResult> {
  const { cards, cardId, to, apply, send, ask } = args;
  const card = cards.find((c) => c.id === cardId);
  if (!card || card.status.id === to.id) return { outcome: 'unchanged' };

  apply(withStatus(cards, cardId, to));
  try {
    await runWithReason(send, ask);
    return { outcome: 'moved' };
  } catch (err) {
    apply(cards);
    if (err instanceof ReasonCancelled) return { outcome: 'cancelled' };
    return {
      outcome: 'refused',
      message: messageOf(err),
      ...(isBlockedRefusal(err) ? { blocked: true as const } : {}),
    };
  }
}

/** The status next to `current` in the workflow (delta -1 or +1), or null at the ends. */
export function neighbourStatus<T extends { id: string }>(
  statuses: T[],
  currentId: string,
  delta: -1 | 1,
): T | null {
  const i = statuses.findIndex((s) => s.id === currentId);
  return i < 0 ? null : (statuses[i + delta] ?? null);
}

export type FocusKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

/**
 * Where the keyboard focus goes. `grid` is one lane: a list of columns, each a list of card ids
 * from top to bottom. Up and down stay in the column; left and right go to the nearest column
 * that has cards, keeping the row where they can. Returns null when there is nowhere to go.
 */
export function focusTarget(grid: string[][], currentId: string, key: FocusKey): string | null {
  const col = grid.findIndex((ids) => ids.includes(currentId));
  if (col < 0) return null;
  const row = grid[col]!.indexOf(currentId);
  if (key === 'ArrowUp') return grid[col]![row - 1] ?? null;
  if (key === 'ArrowDown') return grid[col]![row + 1] ?? null;
  const step = key === 'ArrowLeft' ? -1 : 1;
  for (let c = col + step; c >= 0 && c < grid.length; c += step) {
    const ids = grid[c]!;
    if (ids.length > 0) return ids[Math.min(row, ids.length - 1)] ?? null;
  }
  return null;
}

/** A card the person may drag and edit. Done cards stay visible but can still be reopened. */
export const cardLabel = (c: Card) => `${c.key} ${c.title}`;
