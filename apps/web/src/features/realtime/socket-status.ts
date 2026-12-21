'use client';

import { useSyncExternalStore } from 'react';
import type { SocketStatus } from './socket-logic';

/**
 * Whether the live socket is connected, readable from any component. A tiny store outside React,
 * because the connection lives for the whole tab and the bell, in another part of the tree, only
 * needs to know whether polling is still needed.
 */
let current: SocketStatus = 'idle';
const listeners = new Set<() => void>();

export function setSocketStatus(status: SocketStatus) {
  if (status === current) return;
  current = status;
  listeners.forEach((l) => l());
}

export const getSocketStatus = () => current;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True only while the socket is connected. False on the server and before it has connected. */
export function useSocketStatus(): SocketStatus {
  return useSyncExternalStore(subscribe, () => current, () => 'idle' as SocketStatus);
}
