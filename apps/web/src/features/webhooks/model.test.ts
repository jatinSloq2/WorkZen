import { describe, expect, it } from 'vitest';
import { WEBHOOK_EVENTS } from './api';
import { EVENT_LABELS, eventLabel, urlProblem } from './model';

describe('webhook model', () => {
  it('labels every event, and the test event', () => {
    expect(Object.keys(EVENT_LABELS)).toEqual([...WEBHOOK_EVENTS]);
    expect(eventLabel('ping')).toBe('Test event');
    expect(eventLabel('something.new')).toBe('something.new');
  });

  it('accepts only https addresses', () => {
    expect(urlProblem('')).toBeUndefined();
    expect(urlProblem('https://example.com/hook')).toBeUndefined();
    expect(urlProblem('http://example.com')).toBe('Use an https address');
    expect(urlProblem('example.com')).toBe('Enter a full https address');
  });
});
