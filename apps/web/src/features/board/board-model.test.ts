import { describe, expect, it, vi } from 'vitest';
import type { BulkResultDto, IssueStatusDto } from '@work/shared';
import { ApiError } from '@/lib/api-client';
import { mergeBulkResults, needingReason } from '@/features/issues/reason';
import {
  boardCards,
  columnsOf,
  focusTarget,
  lanesOf,
  neighbourStatus,
  performMove,
  type Card,
} from './board-model';

const status = (id: string, name: string, category: IssueStatusDto['category']): IssueStatusDto => ({
  id,
  name,
  category,
});
const todo = status('s-todo', 'To Do', 'todo');
const doing = status('s-doing', 'In Progress', 'in_progress');
const review = status('s-review', 'In Review', 'in_review');
const workflow = [todo, doing, review].map((s, position) => ({ ...s, position }));

let n = 0;
function card(over: Partial<Card> & { status?: IssueStatusDto } = {}): Card {
  n += 1;
  return {
    id: `c${n}`,
    key: `WEB-${n}`,
    number: n,
    title: `Card ${n}`,
    project: { id: 'p', key: 'WEB', name: 'Web' },
    type: { id: 't', name: 'Task', icon: 'task' },
    status: todo,
    priority: 'medium',
    assignee: null,
    reviewer: null,
    reporter: null,
    startDate: null,
    dueDate: null,
    estimateHours: null,
    labels: [],
    parentId: null,
    epic: null,
    subtaskCount: 0,
    subtasksDone: 0,
    progress: null,
    customValues: {},
    overdue: false,
    blocked: false,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...over,
  } as Card;
}

describe('columns and lanes', () => {
  it('puts each card in its status column, most urgent first', () => {
    const low = card({ priority: 'low' });
    const urgent = card({ priority: 'urgent' });
    const inReview = card({ status: review });
    const cols = columnsOf([low, urgent, inReview], workflow);
    expect(cols['s-todo']!.map((c) => c.id)).toEqual([urgent.id, low.id]);
    expect(cols['s-review']!.map((c) => c.id)).toEqual([inReview.id]);
    expect(cols['s-doing']).toEqual([]);
  });

  it('keeps epics off the board; they are filters and lanes', () => {
    const epic = card({ type: { id: 'e', name: 'Epic', icon: 'epic' } });
    const task = card();
    expect(boardCards([epic, task])).toEqual([task]);
  });

  it('builds assignee lanes A to Z with the unassigned lane last', () => {
    const bea = card({ assignee: { id: 'b', name: 'Bea' } });
    const ann = card({ assignee: { id: 'a', name: 'Ann' } });
    const nobody = card();
    const lanes = lanesOf([bea, nobody, ann], 'assignee');
    expect(lanes.map((l) => l.label)).toEqual(['Ann', 'Bea', 'Unassigned']);
  });

  it('builds epic lanes, with "No epic" last', () => {
    const inEpic = card({ epic: { id: 'e1', key: 'WEB-1', title: 'Launch' } });
    const loose = card();
    const lanes = lanesOf([loose, inEpic], 'epic');
    expect(lanes.map((l) => l.label)).toEqual(['WEB-1 · Launch', 'No epic']);
    expect(lanesOf([loose], 'none')).toHaveLength(1);
  });
});

describe('moving a card', () => {
  it('shows the card in the new column at once and keeps it when the server agrees', async () => {
    const a = card();
    const shown: Card[][] = [];
    const send = vi.fn().mockResolvedValue({});
    const result = await performMove({
      cards: [a],
      cardId: a.id,
      to: doing,
      apply: (cards) => shown.push(cards),
      send,
      ask: async () => null,
    });
    expect(result).toEqual({ outcome: 'moved' });
    expect(shown).toHaveLength(1);
    expect(shown[0]![0]!.status.id).toBe(doing.id);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('puts the card back and returns the reason when the server refuses', async () => {
    const a = card();
    const shown: Card[][] = [];
    const refusal = new ApiError(409, 'TRANSITION_NOT_ALLOWED', 'To Do cannot move straight to Done');
    const result = await performMove({
      cards: [a],
      cardId: a.id,
      to: { ...doing, id: 's-done', name: 'Done', category: 'done' },
      apply: (cards) => shown.push(cards),
      send: async () => {
        throw refusal;
      },
      ask: async () => 'unused',
    });
    expect(result).toEqual({
      outcome: 'refused',
      message: 'To Do cannot move straight to Done',
    });
    // First the optimistic move, then the rollback to exactly the cards it started with.
    expect(shown).toHaveLength(2);
    expect(shown[0]![0]!.status.name).toBe('Done');
    expect(shown[1]).toEqual([a]);
    expect(shown[1]![0]!.status.id).toBe(todo.id);
  });

  it('asks for a reason when the server wants one, then sends the move again with it', async () => {
    const a = card({ status: review });
    const send = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(422, 'REASON_REQUIRED', 'Give a reason'))
      .mockResolvedValueOnce({});
    const ask = vi.fn().mockResolvedValue('Missing tests');
    const apply = vi.fn();
    const result = await performMove({ cards: [a], cardId: a.id, to: doing, apply, send, ask });
    expect(result).toEqual({ outcome: 'moved' });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenNthCalledWith(1);
    expect(send).toHaveBeenNthCalledWith(2, 'Missing tests');
    expect(apply).toHaveBeenCalledTimes(1); // no rollback
  });

  it('puts the card back, quietly, when the reason dialog is cancelled', async () => {
    const a = card({ status: review });
    const apply = vi.fn();
    const result = await performMove({
      cards: [a],
      cardId: a.id,
      to: doing,
      apply,
      send: async () => {
        throw new ApiError(422, 'REASON_REQUIRED', 'Give a reason');
      },
      ask: async () => null,
    });
    expect(result).toEqual({ outcome: 'cancelled' });
    expect(apply).toHaveBeenLastCalledWith([a]);
  });

  it('puts the card back when the retry with a reason is refused too', async () => {
    const a = card({ status: review });
    const apply = vi.fn();
    const send = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(422, 'REASON_REQUIRED', 'Give a reason'))
      .mockRejectedValueOnce(new ApiError(409, 'ISSUE_CHANGED', 'Changed by someone else'));
    const result = await performMove({
      cards: [a],
      cardId: a.id,
      to: doing,
      apply,
      send,
      ask: async () => 'Because',
    });
    expect(result).toEqual({ outcome: 'refused', message: 'Changed by someone else' });
    expect(apply).toHaveBeenLastCalledWith([a]);
  });

  it('does nothing for the same column or an unknown card', async () => {
    const a = card();
    const send = vi.fn();
    const apply = vi.fn();
    const same = await performMove({ cards: [a], cardId: a.id, to: todo, apply, send, ask: vi.fn() });
    const unknown = await performMove({ cards: [a], cardId: 'x', to: doing, apply, send, ask: vi.fn() });
    expect(same.outcome).toBe('unchanged');
    expect(unknown.outcome).toBe('unchanged');
    expect(send).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });
});

describe('keyboard', () => {
  const grid = [['a1', 'a2'], [], ['c1']];

  it('moves up and down inside a column and stops at the ends', () => {
    expect(focusTarget(grid, 'a1', 'ArrowDown')).toBe('a2');
    expect(focusTarget(grid, 'a2', 'ArrowUp')).toBe('a1');
    expect(focusTarget(grid, 'a1', 'ArrowUp')).toBeNull();
    expect(focusTarget(grid, 'a2', 'ArrowDown')).toBeNull();
  });

  it('skips empty columns going sideways and keeps the row where it can', () => {
    expect(focusTarget(grid, 'a2', 'ArrowRight')).toBe('c1');
    expect(focusTarget(grid, 'c1', 'ArrowLeft')).toBe('a1');
    expect(focusTarget(grid, 'c1', 'ArrowRight')).toBeNull();
    expect(focusTarget(grid, 'nope', 'ArrowDown')).toBeNull();
  });

  it('finds the next and previous status for Alt+Arrow', () => {
    expect(neighbourStatus(workflow, 's-doing', 1)?.id).toBe('s-review');
    expect(neighbourStatus(workflow, 's-doing', -1)?.id).toBe('s-todo');
    expect(neighbourStatus(workflow, 's-todo', -1)).toBeNull();
    expect(neighbourStatus(workflow, 's-review', 1)).toBeNull();
  });
});

describe('bulk status with reasons', () => {
  const first: BulkResultDto = {
    action: 'status',
    results: [
      { issueId: 'a', key: 'WEB-1', outcome: 'done' },
      { issueId: 'b', key: 'WEB-2', outcome: 'refused', code: 'REASON_REQUIRED', message: 'Give a reason' },
      { issueId: 'c', key: 'WEB-3', outcome: 'refused', code: 'TRANSITION_NOT_ALLOWED', message: 'No' },
    ],
    summary: { done: 1, refused: 2, failed: 0 },
  };

  it('picks out only the issues refused for a missing reason', () => {
    expect(needingReason(first)).toEqual(['b']);
  });

  it('replaces the refusals of the retried issues and recounts', () => {
    const second: BulkResultDto = {
      action: 'status',
      results: [{ issueId: 'b', key: 'WEB-2', outcome: 'done' }],
      summary: { done: 1, refused: 0, failed: 0 },
    };
    const merged = mergeBulkResults(first, second);
    expect(merged.results.map((r) => r.outcome)).toEqual(['done', 'done', 'refused']);
    expect(merged.summary).toEqual({ done: 2, refused: 1, failed: 0 });
  });
});

describe('a refused forward move of a blocked issue', () => {
  it('puts the card back and returns the server’s reason, marked as a blocked refusal', async () => {
    const a = card({ status: doing, blocked: true });
    const shown: Card[][] = [];
    const reason = 'WEB-1 is blocked. Resolve the blocker before moving it forward';
    const result = await performMove({
      cards: [a],
      cardId: a.id,
      to: review,
      apply: (cards) => shown.push(cards),
      send: async () => {
        throw new ApiError(409, 'ISSUE_BLOCKED', reason);
      },
      ask: async () => 'unused',
    });
    expect(result).toEqual({ outcome: 'refused', message: reason, blocked: true });
    // Optimistic move first, then back to exactly the cards it started with.
    expect(shown).toHaveLength(2);
    expect(shown[0]![0]!.status.id).toBe(review.id);
    expect(shown[1]).toEqual([a]);
    expect(shown[1]![0]!.blocked).toBe(true);
  });

  it('does not mark other refusals as blocked', async () => {
    const a = card();
    const result = await performMove({
      cards: [a],
      cardId: a.id,
      to: doing,
      apply: () => undefined,
      send: async () => {
        throw new ApiError(409, 'TRANSITION_NOT_ALLOWED', 'Not allowed');
      },
      ask: async () => null,
    });
    expect(result.blocked).toBeUndefined();
  });
});
