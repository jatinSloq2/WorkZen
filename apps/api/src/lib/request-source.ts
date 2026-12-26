import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Where the current request came from, when it is not the web app. `audit.record` adds it to every
 * entry, so the services need no extra parameter to say "done through the API".
 */
export const requestSource = new AsyncLocalStorage<{ via: 'api'; apiKey: string }>();
