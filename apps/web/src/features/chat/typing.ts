import { useEffect, useState, useSyncExternalStore } from 'react';

/** Who is writing, from the live stream. A name disappears a few seconds after its last push. */
const SHOWN_MS = 5_000;
const writers = new Map<string, Map<string, { name: string; until: number }>>();
const listeners = new Set<() => void>();
let version = 0;

export function noteTyping(conversationId: string, who: { memberId: string; name: string }) {
  const found = writers.get(conversationId) ?? new Map();
  found.set(who.memberId, { name: who.name, until: Date.now() + SHOWN_MS });
  writers.set(conversationId, found);
  version += 1;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useTyping(conversationId: string): string[] {
  useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );
  const [, tick] = useState(0);
  const now = Date.now();
  const names = [...(writers.get(conversationId)?.values() ?? [])]
    .filter((w) => w.until > now)
    .map((w) => w.name);
  useEffect(() => {
    if (names.length === 0) return;
    const timer = setTimeout(() => tick((n) => n + 1), 1_000);
    return () => clearTimeout(timer);
  });
  return names;
}
