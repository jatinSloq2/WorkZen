import { describe, expect, it } from 'vitest';
import { formatAge, formatBytes, reasonProblem } from './format';

describe('platform formatting', () => {
  it('formats bytes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1023)).toBe('1023 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatBytes(-1)).toBe('0 B');
  });

  it('checks the reason like the API does', () => {
    expect(reasonProblem('too short')).toMatch(/at least 10/);
    expect(reasonProblem('          x          ')).toMatch(/at least 10/);
    expect(reasonProblem('a'.repeat(10))).toBeUndefined();
    expect(reasonProblem('a'.repeat(300))).toBeUndefined();
    expect(reasonProblem('a'.repeat(301))).toMatch(/under 300/);
  });

  it('formats ages', () => {
    expect(formatAge(null)).toBe('never');
    expect(formatAge(30)).toBe('30 seconds');
    expect(formatAge(600)).toBe('10 minutes');
    expect(formatAge(3 * 3600)).toBe('3 hours');
    expect(formatAge(5 * 86400)).toBe('5 days');
  });
});
