import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SOCKET_EVENT_NEW_NOTIFICATION, SOCKET_EVENT_UNREAD_COUNT } from '@work/shared';
import { createSocketManager, type LiveSocket, type ManagerDeps } from './socket-manager';
import type { SocketState } from './socket-logic';

/** A socket that records what it is asked and lets a test make it say things. */
class FakeSocket implements LiveSocket {
  handlers = new Map<string, (...args: unknown[]) => void>();
  closed = false;
  on(event: string, handler: (...args: unknown[]) => void) {
    this.handlers.set(event, handler);
    return this;
  }
  close() {
    this.closed = true;
  }
  say(event: string, ...args: unknown[]) {
    this.handlers.get(event)?.(...args);
  }
}

function setup(overrides: Partial<ManagerDeps> = {}) {
  const sockets: FakeSocket[] = [];
  const statuses: string[] = [];
  const unread: { organizationId: string; unread: number }[] = [];
  const news: { organizationId: string }[] = [];
  const trouble: number[] = [];
  const deps: ManagerDeps = {
    url: 'http://localhost:4000',
    createSocket: () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    },
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
    random: () => 1, // the longest wait, so delays are exactly 1s, 2s, 4s ...
    onStatus: (state: SocketState) => statuses.push(`${state.status}:${state.attempt}`),
    onUnread: (p) => unread.push(p),
    onNew: (p) => news.push(p),
    onTrouble: (attempt) => trouble.push(attempt),
    ...overrides,
  };
  return { manager: createSocketManager(deps), sockets, statuses, unread, news, trouble };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('connecting', () => {
  it('opens one socket on start and reports connecting then connected', () => {
    const t = setup();
    t.manager.start();
    expect(t.sockets).toHaveLength(1);
    t.sockets[0]!.say('connect');
    expect(t.statuses).toEqual(['connecting:0', 'connected:0']);
    expect(t.manager.getState()).toEqual({ status: 'connected', attempt: 0 });
  });

  it('never has two connections: starting again does nothing', () => {
    const t = setup();
    t.manager.start();
    t.manager.start();
    t.sockets[0]!.say('connect');
    t.manager.start();
    expect(t.sockets).toHaveLength(1);
  });

  it('connects to the address it was given', () => {
    const urls: string[] = [];
    const t = setup({
      url: 'https://app.example.com',
      createSocket: (u) => {
        urls.push(u);
        return new FakeSocket();
      },
    });
    t.manager.start();
    expect(urls).toEqual(['https://app.example.com']);
  });
});

describe('reconnecting with backoff', () => {
  it('waits, then tries again, with a longer wait each time', () => {
    const t = setup();
    t.manager.start();
    t.sockets[0]!.say('connect_error');
    expect(t.manager.getState()).toEqual({ status: 'waiting', attempt: 1 });
    expect(t.sockets[0]!.closed).toBe(true);

    vi.advanceTimersByTime(999);
    expect(t.sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(t.sockets).toHaveLength(2);
    expect(t.manager.getState()).toEqual({ status: 'connecting', attempt: 1 });

    t.sockets[1]!.say('connect_error');
    vi.advanceTimersByTime(1_999);
    expect(t.sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(t.sockets).toHaveLength(3);

    t.sockets[2]!.say('connect_error');
    vi.advanceTimersByTime(3_999);
    expect(t.sockets).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(t.sockets).toHaveLength(4);
  });

  it('starts the waits over after a successful connection', () => {
    const t = setup();
    t.manager.start();
    t.sockets[0]!.say('connect_error');
    vi.advanceTimersByTime(1_000);
    t.sockets[1]!.say('connect');
    expect(t.manager.getState().attempt).toBe(0);
    t.sockets[1]!.say('disconnect');
    expect(t.manager.getState()).toEqual({ status: 'waiting', attempt: 1 });
    vi.advanceTimersByTime(1_000);
    expect(t.sockets).toHaveLength(3);
  });

  it('treats a lost connection like a refused one', () => {
    const t = setup();
    t.manager.start();
    t.sockets[0]!.say('connect');
    t.sockets[0]!.say('disconnect', 'transport close');
    expect(t.statuses).toEqual(['connecting:0', 'connected:0', 'waiting:1']);
    vi.advanceTimersByTime(1_000);
    expect(t.sockets).toHaveLength(2);
  });

  it('plans only one retry even if a socket reports two failures', () => {
    const t = setup();
    t.manager.start();
    t.sockets[0]!.say('connect_error');
    t.sockets[0]!.say('disconnect');
    vi.advanceTimersByTime(60_000);
    expect(t.sockets).toHaveLength(2);
  });

  it('asks to check the session after repeated failures, not on every one', () => {
    const t = setup();
    t.manager.start();
    for (let i = 0; i < 6; i++) {
      t.sockets[i]!.say('connect_error');
      vi.advanceTimersByTime(30_000);
    }
    expect(t.trouble).toEqual([3, 6]);
  });

  it('reconnects at once when nudged while waiting, and does nothing otherwise', () => {
    const t = setup();
    t.manager.nudge(); // not started
    expect(t.sockets).toHaveLength(0);
    t.manager.start();
    t.manager.nudge(); // connecting
    expect(t.sockets).toHaveLength(1);
    t.sockets[0]!.say('connect_error');
    t.manager.nudge();
    expect(t.sockets).toHaveLength(2);
    // The wait that was planned is cancelled: no third socket appears later.
    vi.advanceTimersByTime(60_000);
    expect(t.sockets).toHaveLength(2);
  });
});

describe('stopping', () => {
  it('closes the socket and plans nothing more', () => {
    const t = setup();
    t.manager.start();
    t.sockets[0]!.say('connect');
    t.manager.stop();
    expect(t.sockets[0]!.closed).toBe(true);
    expect(t.manager.getState()).toEqual({ status: 'stopped', attempt: 0 });
    vi.advanceTimersByTime(120_000);
    expect(t.sockets).toHaveLength(1);
  });

  it('cancels a planned retry', () => {
    const t = setup();
    t.manager.start();
    t.sockets[0]!.say('connect_error');
    t.manager.stop();
    vi.advanceTimersByTime(120_000);
    expect(t.sockets).toHaveLength(1);
  });

  it('can be started again afterwards', () => {
    const t = setup();
    t.manager.start();
    t.manager.stop();
    t.manager.start();
    expect(t.sockets).toHaveLength(2);
    expect(t.manager.getState().status).toBe('connecting');
  });

  it('ignores whatever a closed or replaced socket still says', () => {
    const t = setup();
    t.manager.start();
    const first = t.sockets[0]!;
    first.say('connect_error');
    vi.advanceTimersByTime(1_000);
    const second = t.sockets[1]!;
    second.say('connect');
    // The first socket, long closed, reports late.
    first.say('connect');
    first.say('disconnect');
    first.say(SOCKET_EVENT_UNREAD_COUNT, { organizationId: 'o1', unread: 9 });
    expect(t.manager.getState()).toEqual({ status: 'connected', attempt: 0 });
    expect(t.unread).toEqual([]);

    t.manager.stop();
    second.say(SOCKET_EVENT_UNREAD_COUNT, { organizationId: 'o1', unread: 4 });
    second.say('disconnect');
    expect(t.unread).toEqual([]);
    expect(t.manager.getState().status).toBe('stopped');
  });
});

describe('pushes', () => {
  it('passes on an unread count', () => {
    const t = setup();
    t.manager.start();
    t.sockets[0]!.say('connect');
    t.sockets[0]!.say(SOCKET_EVENT_UNREAD_COUNT, { organizationId: 'org-1', unread: 5 });
    expect(t.unread).toEqual([{ organizationId: 'org-1', unread: 5 }]);
  });

  it('passes on only the organization of a new notification, never its text', () => {
    const t = setup();
    t.manager.start();
    t.sockets[0]!.say('connect');
    t.sockets[0]!.say(SOCKET_EVENT_NEW_NOTIFICATION, {
      organizationId: 'org-1',
      notification: { summary: 'Eli commented on WEB-12', issueTitle: 'Secret merger plan' },
    });
    expect(t.news).toEqual([{ organizationId: 'org-1' }]);
    expect(JSON.stringify(t.news)).not.toMatch(/Secret|Eli|WEB-12/);
  });

  it('drops a push that is not what was expected', () => {
    const t = setup();
    t.manager.start();
    t.sockets[0]!.say('connect');
    for (const payload of [null, 'x', {}, { organizationId: 'org-1', unread: -4 }, { unread: 2 }]) {
      t.sockets[0]!.say(SOCKET_EVENT_UNREAD_COUNT, payload);
    }
    for (const payload of [null, 7, {}, { organizationId: 3 }]) {
      t.sockets[0]!.say(SOCKET_EVENT_NEW_NOTIFICATION, payload);
    }
    expect(t.unread).toEqual([]);
    expect(t.news).toEqual([]);
    expect(t.manager.getState().status).toBe('connected');
  });

  it('keeps working when closing a socket throws', () => {
    const bad = new FakeSocket();
    bad.close = () => {
      throw new Error('already closed');
    };
    const t = setup({ createSocket: () => bad });
    t.manager.start();
    expect(() => bad.say('connect_error')).not.toThrow();
    expect(t.manager.getState().status).toBe('waiting');
  });
});
