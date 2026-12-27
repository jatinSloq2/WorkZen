import type { NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

const origin = process.env.API_ORIGIN ?? 'http://localhost:4000';

/**
 * Passes the API's event stream to the browser. A route of its own, ahead of the general /api
 * rewrite, so that the body is streamed through as it arrives.
 */
export async function GET(request: NextRequest) {
  const upstream = await fetch(`${origin}/api/v1/events`, {
    headers: { cookie: request.headers.get('cookie') ?? '', accept: 'text/event-stream' },
    cache: 'no-store',
    signal: request.signal,
  }).catch(() => null);
  if (!upstream?.ok || !upstream.body) {
    return new Response(null, { status: upstream?.status ?? 502 });
  }
  return new Response(upstream.body, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
