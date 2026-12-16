import { describe, expect, it } from 'vitest';
import {
  EPIC_ICON,
  MAX_HIERARCHY_DEPTH,
  isEpicType,
  progressOf,
  transitionIssueSchema,
  updateIssueSchema,
} from './issues';

describe('hierarchy vocabulary', () => {
  it('allows three levels and recognises the epic type by its icon', () => {
    expect(MAX_HIERARCHY_DEPTH).toBe(3);
    expect(isEpicType({ icon: EPIC_ICON })).toBe(true);
    expect(isEpicType({ icon: 'task' })).toBe(false);
  });

  it('calculates progress as the share of done children, and 0 for none', () => {
    expect(progressOf(2, 4)).toEqual({ total: 4, done: 2, percent: 50 });
    expect(progressOf(2, 3).percent).toBe(67);
    expect(progressOf(0, 0)).toEqual({ total: 0, done: 0, percent: 0 });
    expect(progressOf(5, 5).percent).toBe(100);
  });
});

describe('issue schemas', () => {
  it('accepts a parent id, null to detach, and refuses a malformed id', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(updateIssueSchema.safeParse({ parentId: id }).success).toBe(true);
    expect(updateIssueSchema.safeParse({ parentId: null }).success).toBe(true);
    expect(updateIssueSchema.safeParse({ parentId: 'x' }).success).toBe(false);
  });

  it('requires a status id to transition', () => {
    expect(transitionIssueSchema.safeParse({}).success).toBe(false);
    expect(transitionIssueSchema.safeParse({ statusId: 'x' }).success).toBe(false);
    expect(
      transitionIssueSchema.safeParse({ statusId: '11111111-1111-4111-8111-111111111111' }).success,
    ).toBe(true);
  });
});
