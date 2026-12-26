/** Tiny store for "a request is running" and full-screen messages. */
type State = { pending: number; message: string };

let state: State = { pending: 0, message: '' };
const listeners = new Set<() => void>();
const update = (next: Partial<State>) => {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
};

export const busy = {
  get: () => state,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  start: () => update({ pending: state.pending + 1 }),
  done: () => update({ pending: Math.max(0, state.pending - 1) }),
  /** Covers the screen until the next page loads. Pass '' to remove it. */
  block: (message: string) => update({ message }),
};
