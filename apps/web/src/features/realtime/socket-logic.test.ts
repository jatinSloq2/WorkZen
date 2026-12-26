import { describe, expect, it } from 'vitest';
import {
  INITIAL_STATE,
  RECONNECT,
  nextState,
  parseChatPush,
  parseNewPush,
  parseUnreadPush,
  pollingPlan,
  reconnectDelay,
  resolveSocketUrl,
  shouldCheckSession,
  type SocketEvent,
  type SocketState,
} from './socket-logic';

describe('reconnecting', () => {
  it('waits about a second after the first failure and doubles each time', () => {
    const top = (attempt: number) => reconnectDelay(attempt, () => 1);
    const bottom = (attempt: number) => reconnectDelay(attempt, () => 0);
    expect(top(1)).toBe(1_000);
    expect(top(2)).toBe(2_000);
    expect(top(3)).toBe(4_000);
    expect(top(5)).toBe(16_000);
    // Half of the wait is fixed.
    expect(bottom(1)).toBe(500);
    expect(bottom(3)).toBe(2_000);
  });

  it('never waits longer than the cap, however many times it failed', () => {
    for (const attempt of [6, 7, 20, 1_000]) {
      expect(reconnectDelay(attempt, () => 1)).toBe(RECONNECT.maxMs);
      expect(reconnectDelay(attempt, () => 0)).toBe(RECONNECT.maxMs / 2);
    }
  });

  it('spreads the wait out so tabs do not return together', () => {
    const waits = new Set(Array.from({ length: 50 }, (_, i) => reconnectDelay(4, () => i / 50)));
    expect(waits.size).toBeGreaterThan(20);
    for (const w of waits) {
      expect(w).toBeGreaterThanOrEqual(4_000);
      expect(w).toBeLessThanOrEqual(8_000);
    }
  });

  it('treats a nonsense attempt number as the first', () => {
    expect(reconnectDelay(0, () => 1)).toBe(1_000);
    expect(reconnectDelay(-5, () => 1)).toBe(1_000);
  });

  it('asks about the session at the third failure and every third after, not on each try', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 9].map(shouldCheckSession)).toEqual([false, false, true, false, false, true, false, true]);
  });
});

describe('the connection state', () => {
  const run = (events: SocketEvent[], from: SocketState = INITIAL_STATE) => events.reduce(nextState, from);

  it('goes idle, connecting, connected', () => {
    expect(run(['start'])).toEqual({ status: 'connecting', attempt: 0 });
    expect(run(['start', 'open'])).toEqual({ status: 'connected', attempt: 0 });
  });

  it('counts failures while waiting, and a retry keeps the count', () => {
    expect(run(['start', 'drop'])).toEqual({ status: 'waiting', attempt: 1 });
    expect(run(['start', 'drop', 'retry'])).toEqual({ status: 'connecting', attempt: 1 });
    expect(run(['start', 'drop', 'retry', 'drop', 'retry', 'drop'])).toEqual({ status: 'waiting', attempt: 3 });
  });

  it('forgets the failures once connected, so a later drop starts the waits over', () => {
    expect(run(['start', 'drop', 'retry', 'drop', 'retry', 'open'])).toEqual({ status: 'connected', attempt: 0 });
    expect(run(['start', 'open', 'drop'])).toEqual({ status: 'waiting', attempt: 1 });
  });

  it('can be stopped from any state and started again', () => {
    for (const events of [[], ['start'], ['start', 'open'], ['start', 'drop']] as SocketEvent[][]) {
      expect(run([...events, 'stop'])).toEqual({ status: 'stopped', attempt: 0 });
    }
    expect(run(['start', 'drop', 'stop', 'start'])).toEqual({ status: 'connecting', attempt: 0 });
  });

  it('ignores events that make no sense in the current state, returning the same object', () => {
    const connected = run(['start', 'open']);
    expect(nextState(connected, 'start')).toBe(connected);
    expect(nextState(connected, 'open')).toBe(connected);
    expect(nextState(connected, 'retry')).toBe(connected);
    expect(nextState(INITIAL_STATE, 'open')).toBe(INITIAL_STATE);
    expect(nextState(INITIAL_STATE, 'drop')).toBe(INITIAL_STATE);
    const stopped = run(['stop']);
    expect(nextState(stopped, 'stop')).toBe(stopped);
    expect(nextState(stopped, 'open')).toBe(stopped);
    const waiting = run(['start', 'drop']);
    expect(nextState(waiting, 'drop')).toBe(waiting);
    expect(nextState(waiting, 'open')).toBe(waiting);
  });
});

describe('polling as a fallback', () => {
  it('does not poll or refresh on focus while the socket is connected', () => {
    expect(pollingPlan('connected')).toEqual({ refetchInterval: false, refetchOnWindowFocus: false });
  });

  it('polls every minute and refreshes on focus in every other state', () => {
    for (const status of ['idle', 'connecting', 'waiting', 'stopped'] as const) {
      expect(pollingPlan(status)).toEqual({ refetchInterval: 60_000, refetchOnWindowFocus: true });
    }
  });
});

describe('where to connect', () => {
  it('uses the configured address, keeping only its origin', () => {
    expect(resolveSocketUrl('http://localhost:4000', 'http://localhost:3000')).toBe('http://localhost:4000');
    expect(resolveSocketUrl('  https://api.example.com/some/path?x=1 ', 'https://app.example.com')).toBe('https://api.example.com');
    expect(resolveSocketUrl('wss://live.example.com', undefined)).toBe('wss://live.example.com');
  });

  it('falls back to the page’s own origin when nothing is configured', () => {
    expect(resolveSocketUrl(undefined, 'https://app.example.com')).toBe('https://app.example.com');
    expect(resolveSocketUrl('', 'https://app.example.com')).toBe('https://app.example.com');
    expect(resolveSocketUrl('   ', 'http://localhost:3000')).toBe('http://localhost:3000');
  });

  it('gives nothing for an address that is not usable, so the bell stays on polling', () => {
    expect(resolveSocketUrl('not a url', 'http://localhost:3000')).toBeNull();
    expect(resolveSocketUrl('ftp://files.example.com', 'http://localhost:3000')).toBeNull();
    expect(resolveSocketUrl('javascript:alert(1)', 'http://localhost:3000')).toBeNull();
    expect(resolveSocketUrl(undefined, undefined)).toBeNull();
  });
});

describe('what a push may say', () => {
  it('reads an unread count', () => {
    expect(parseUnreadPush({ organizationId: 'org-1', unread: 3 })).toEqual({ organizationId: 'org-1', unread: 3 });
    expect(parseUnreadPush({ organizationId: 'org-1', unread: 0 })).toEqual({ organizationId: 'org-1', unread: 0 });
  });

  it('keeps nothing but the organization and the count', () => {
    const push = parseUnreadPush({ organizationId: 'org-1', unread: 2, title: 'Secret plan', notification: { summary: 'private' } });
    expect(push).toEqual({ organizationId: 'org-1', unread: 2 });
    expect(JSON.stringify(push)).not.toMatch(/Secret|private/);
  });

  it('ignores an unread count that is not a sensible number or has no organization', () => {
    for (const bad of [
      null,
      undefined,
      'text',
      42,
      [],
      {},
      { unread: 3 },
      { organizationId: '', unread: 3 },
      { organizationId: 'x'.repeat(65), unread: 3 },
      { organizationId: 'org-1' },
      { organizationId: 'org-1', unread: -1 },
      { organizationId: 'org-1', unread: 1.5 },
      { organizationId: 'org-1', unread: '3' },
      { organizationId: 'org-1', unread: Number.NaN },
      { organizationId: 'org-1', unread: 10_000_000 },
      { organizationId: 7, unread: 3 },
    ]) {
      expect(parseUnreadPush(bad)).toBeNull();
    }
  });

  it('takes only the organization from a new-notification push, never its text', () => {
    const push = parseNewPush({
      organizationId: 'org-1',
      notification: { id: 'n1', summary: 'Eli commented on WEB-12', issueTitle: 'Secret merger plan' },
    });
    expect(push).toEqual({ organizationId: 'org-1' });
    expect(JSON.stringify(push)).not.toMatch(/Secret|Eli|WEB-12/);
    for (const bad of [null, undefined, 'x', [], {}, { organizationId: '' }, { organizationId: 5 }]) {
      expect(parseNewPush(bad)).toBeNull();
    }
  });
});

describe('a chat push', () => {
  it('keeps only the two ids, never text', () => {
    const push = { organizationId: 'org-1', conversationId: 'c1', body: 'private' };
    expect(parseChatPush(push)).toEqual({ organizationId: 'org-1', conversationId: 'c1' });
    expect(parseChatPush({ organizationId: 'org-1' })).toBeNull();
  });
});
