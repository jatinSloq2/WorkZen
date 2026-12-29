import { describe, expect, it } from 'vitest';
import { addMonths, byDay, monthDays } from './month';

describe('month helpers', () => {
  it('covers whole weeks starting on Monday', () => {
    const days = monthDays('2027-01');
    expect(days[0]).toBe('2026-12-28');
    expect(days.at(-1)).toBe('2027-01-31');
    expect(days.length % 7).toBe(0);
    expect(monthDays('2027-02')).toHaveLength(28);
  });

  it('moves across years', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
  });

  it('puts leave on every day it covers', () => {
    const map = byDay(['2027-01-01', '2027-01-02', '2027-01-03'], {
      truncated: false,
      issues: [],
      holidays: [],
      timeOff: [{ id: '1', start: '2027-01-02', end: '2027-01-09', label: 'Away', mine: false }],
    });
    expect([...map.values()].map((v) => v.length)).toEqual([0, 1, 1]);
  });
});
