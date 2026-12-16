import { describe, expect, it } from 'vitest';
import {
  MAX_BULK_ISSUES,
  bulkIssuesSchema,
  cloneIssueSchema,
  mergeIssueSchema,
  moveIssueSchema,
} from './issue-ops';

const id = '3f1f4b3a-1c3d-4c8f-9a3e-0a0a0a0a0a0a';

describe('bulkIssuesSchema', () => {
  it('accepts each action with its own value', () => {
    const ok = [
      { action: 'status', issueIds: [id], statusId: id },
      { action: 'assignee', issueIds: [id], assigneeId: null },
      { action: 'priority', issueIds: [id], priority: 'high' },
      { action: 'labels', issueIds: [id], mode: 'add', labelIds: [id] },
      { action: 'due_date', issueIds: [id], dueDate: '2027-01-15' },
      { action: 'due_date', issueIds: [id], dueDate: null },
      { action: 'move', issueIds: [id], projectId: id },
      { action: 'delete', issueIds: [id] },
    ];
    for (const body of ok) expect(bulkIssuesSchema.safeParse(body).success, body.action).toBe(true);
  });

  it('refuses an empty list, more than 200 issues, and missing values', () => {
    expect(bulkIssuesSchema.safeParse({ action: 'delete', issueIds: [] }).success).toBe(false);
    const many = Array.from({ length: MAX_BULK_ISSUES + 1 }, () => id);
    expect(bulkIssuesSchema.safeParse({ action: 'delete', issueIds: many }).success).toBe(false);
    expect(bulkIssuesSchema.safeParse({ action: 'status', issueIds: [id] }).success).toBe(false);
    expect(bulkIssuesSchema.safeParse({ action: 'nope', issueIds: [id] }).success).toBe(false);
    expect(bulkIssuesSchema.safeParse({ action: 'delete', issueIds: ['x'] }).success).toBe(false);
    expect(
      bulkIssuesSchema.safeParse({ action: 'due_date', issueIds: [id], dueDate: '2027-02-31' })
        .success,
    ).toBe(false);
  });
});

describe('clone, move and merge schemas', () => {
  it('has sensible defaults and limits', () => {
    expect(cloneIssueSchema.parse({})).toEqual({ includeChildren: false });
    expect(cloneIssueSchema.safeParse({ title: ' ' }).success).toBe(false);
    expect(moveIssueSchema.safeParse({ projectId: 'x' }).success).toBe(false);
    expect(moveIssueSchema.safeParse({ projectId: id }).success).toBe(true);
    expect(mergeIssueSchema.safeParse({ into: '' }).success).toBe(false);
    expect(mergeIssueSchema.parse({ into: ' WEB-3 ' })).toEqual({ into: 'WEB-3' });
  });
});
