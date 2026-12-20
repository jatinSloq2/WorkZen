import { describe, expect, it } from 'vitest';
import { moveHighlight, offered, pickerQuery, typedKey } from './issue-picker-model';

describe('typing a key as a shortcut', () => {
  it('recognises a whole key in any case, with spaces around it', () => {
    expect(typedKey('WEB-12')).toBe('WEB-12');
    expect(typedKey(' web-7 ')).toBe('web-7');
  });
  it('does not treat words or half a key as a key', () => {
    for (const t of ['', 'login', 'WEB-', '-12', 'WEB 12', 'WEB-0', 'W-1']) expect(typedKey(t)).toBeNull();
  });
});

describe('the suggestions', () => {
  it('leave out issues that are already chosen', () => {
    const r = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(offered(r, ['b'])).toEqual([{ id: 'a' }, { id: 'c' }]);
    expect(offered(r, [])).toEqual(r);
  });
  it('ask the issue list, which applies the visibility rules, for a few matches', () => {
    expect(pickerQuery('  login ')).toEqual({ q: 'login', pageSize: 8 });
    expect(pickerQuery('x', 'p1')).toEqual({ q: 'x', pageSize: 8, projectId: 'p1' });
  });
});

describe('the arrow keys', () => {
  it('start at the first or last suggestion and wrap around', () => {
    expect(moveHighlight(-1, 'ArrowDown', 3)).toBe(0);
    expect(moveHighlight(2, 'ArrowDown', 3)).toBe(0);
    expect(moveHighlight(0, 'ArrowDown', 3)).toBe(1);
    expect(moveHighlight(-1, 'ArrowUp', 3)).toBe(2);
    expect(moveHighlight(0, 'ArrowUp', 3)).toBe(2);
    expect(moveHighlight(2, 'ArrowUp', 3)).toBe(1);
  });
  it('highlight nothing when there is nothing to choose', () => {
    expect(moveHighlight(0, 'ArrowDown', 0)).toBe(-1);
  });
});
