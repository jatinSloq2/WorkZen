import { describe, expect, it } from 'vitest';
import { place, range } from './timeline';

describe('timeline helpers', () => {
  it('starts on a Monday and covers the dates', () => {
    const weeks = range(['2027-03-10'], '2027-01-06');
    expect(weeks[0]).toBe('2026-12-28');
    expect(weeks.at(-1)! <= '2027-03-10').toBe(true);
  });

  it('places a bar by its days', () => {
    const weeks = ['2027-01-04', '2027-01-11'];
    expect(place(weeks, '2027-01-04', '2027-01-10')).toEqual({ left: 0, width: 50 });
    expect(place(weeks, '2026-01-01', '2026-01-02')).toBeNull();
  });
});
