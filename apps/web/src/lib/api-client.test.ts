import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from './api-client';

const mockFetch = (status: number, body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );

afterEach(() => vi.unstubAllGlobals());

describe('api client', () => {
  it('unwraps successful responses', async () => {
    mockFetch(200, { success: true, data: { hello: 'world' } });
    expect(await api('/x')).toEqual({ hello: 'world' });
  });

  it('throws ApiError with code and field errors', async () => {
    mockFetch(422, {
      success: false,
      code: 'VALIDATION_FAILED',
      message: 'Bad',
      errors: { email: ['Nope'] },
    });
    const err = await api('/x', { method: 'POST', body: {} }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: 422,
      code: 'VALIDATION_FAILED',
      fieldErrors: { email: ['Nope'] },
    });
  });

  it('turns network failures and non-JSON responses into friendly errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('failed');
      }),
    );
    expect(await api('/x').catch((e) => e)).toMatchObject({ status: 0, code: 'NETWORK' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>bad gateway</html>', { status: 502 })),
    );
    expect(await api('/x').catch((e) => e)).toMatchObject({
      status: 502,
      message: 'Something went wrong. Try again.',
    });
  });
});
