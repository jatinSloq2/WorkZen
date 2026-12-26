import type { ApiResponse } from '@work/shared';
import { busy } from './busy';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string | undefined,
    message: string,
    public readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type RequestOptions = { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown };

const inFlight = new Map<string, Promise<unknown>>();

/**
 * Sends a request and reports it to the busy indicator. A change that is repeated while the
 * first one is still running (a double click) shares its result and is not sent twice.
 */
export function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body } = options;
  const key = method === 'GET' ? '' : `${method} ${path} ${JSON.stringify(body)}`;
  const running = key ? inFlight.get(key) : undefined;
  if (running) return running as Promise<T>;

  busy.start();
  const result = send<T>(path, options).finally(() => {
    busy.done();
    inFlight.delete(key);
  });
  if (key) inFlight.set(key, result);
  return result;
}

/** Calls the API through the same-origin /api proxy and unwraps the { success, data } envelope. */
async function send<T>(
  path: string,
  { method = 'GET', body }: RequestOptions = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(
      0,
      'NETWORK',
      'Can’t reach the server. Check your connection and try again.',
    );
  }

  const json = (await res.json().catch(() => null)) as ApiResponse<T> | null;
  if (!res.ok || !json || !json.success) {
    const failure = json && !json.success ? json : undefined;
    throw new ApiError(
      res.status,
      failure?.code,
      failure?.message ?? 'Something went wrong. Try again.',
      failure?.errors,
    );
  }
  return json.data;
}

/** Builds "?a=1&b=2" from the values that are set. */
export function queryString(
  params: Record<string, string | number | string[] | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const item of value) search.append(key, item);
    } else if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}
