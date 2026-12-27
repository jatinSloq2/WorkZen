/**
 * What lives only while the app is open: the unsent draft of each conversation and the messages
 * still on their way. Keys carry the member id, so another sign-in in the same tab sees none of it.
 */
import { useSyncExternalStore } from 'react';
import type { ChatQuoteDto, RichDoc } from '@work/shared';

export const storeKey = (memberId: string, conversationId: string) =>
  `${memberId}:${conversationId}`;

// ---------- Drafts ----------

export type Draft = { doc: RichDoc | null; replyTo: ChatQuoteDto | null };

const drafts = new Map<string, Draft>();

export const getDraft = (key: string): Draft => drafts.get(key) ?? { doc: null, replyTo: null };

export function saveDraft(key: string, patch: Partial<Draft>) {
  const next = { ...getDraft(key), ...patch };
  if (next.doc || next.replyTo) drafts.set(key, next);
  else drafts.delete(key);
}

// ---------- Outbox ----------

export type Outgoing = {
  /** Also the id the message gets on the server, so a second try cannot post it twice. */
  id: string;
  body: RichDoc;
  replyTo: ChatQuoteDto | null;
  createdAt: string;
  /** Why it was not sent, or null while it is on its way. */
  error: string | null;
};

/** A request with no answer must not hold up the ones behind it for ever. */
const SEND_TIMEOUT_MS = 20_000;
const EMPTY: Outgoing[] = [];

const boxes = new Map<string, Outgoing[]>();
const senders = new Map<string, () => Promise<void>>();
/** One chain per conversation, so messages arrive in the order they were written. */
const queues = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

function update(key: string, change: (items: Outgoing[]) => Outgoing[]) {
  boxes.set(key, change(boxes.get(key) ?? EMPTY));
  listeners.forEach((notify) => notify());
}

function withTimeout(work: Promise<void>) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('No answer from the server.')),
      SEND_TIMEOUT_MS,
    );
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

function enqueue(key: string, id: string) {
  const run = async () => {
    const send = senders.get(id);
    if (!send) return;
    try {
      await withTimeout(send());
      senders.delete(id);
      // The query cache tells the screen on the next tick. Taking the bubble away after that
      // means the message never blinks out in between.
      setTimeout(() => discardOutgoing(key, id), 50);
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Something went wrong';
      update(key, (items) => items.map((o) => (o.id === id ? { ...o, error } : o)));
    }
  };
  queues.set(key, (queues.get(key) ?? Promise.resolve()).then(run));
}

export function sendOutgoing(key: string, item: Outgoing, send: () => Promise<void>) {
  senders.set(item.id, send);
  update(key, (items) => [...items, item]);
  enqueue(key, item.id);
}

export function retryOutgoing(key: string, id: string) {
  update(key, (items) => items.map((o) => (o.id === id ? { ...o, error: null } : o)));
  enqueue(key, id);
}

export function discardOutgoing(key: string, id: string) {
  senders.delete(id);
  if (boxes.get(key)?.some((o) => o.id === id)) {
    update(key, (items) => items.filter((o) => o.id !== id));
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useOutbox = (key: string) =>
  useSyncExternalStore(
    subscribe,
    () => boxes.get(key) ?? EMPTY,
    () => EMPTY,
  );
