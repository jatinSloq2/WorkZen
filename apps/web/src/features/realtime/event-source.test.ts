import { describe, expect, it, vi } from 'vitest';
import { createEventConnection } from './event-source';

describe('event connection', () => {
  it('maps open, error and data events, and ignores bad data', () => {
    const listeners = new Map<string, (e: unknown) => void>();
    const close = vi.fn();
    const connection = createEventConnection('/api/v1/events', () => ({
      addEventListener: (type: string, fn: unknown) =>
        void listeners.set(type, fn as (e: unknown) => void),
      close,
    }));
    const opened = vi.fn();
    const failed = vi.fn();
    const changed = vi.fn();
    connection.on('connect', opened);
    connection.on('connect_error', failed);
    connection.on('chat:changed', changed);

    listeners.get('open')!({});
    listeners.get('error')!({});
    listeners.get('chat:changed')!({ data: '{"conversationId":"c1"}' });
    listeners.get('chat:changed')!({ data: 'not json' });
    connection.close();

    expect(opened).toHaveBeenCalledTimes(1);
    expect(failed).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenCalledWith({ conversationId: 'c1' });
    expect(close).toHaveBeenCalled();
  });
});
