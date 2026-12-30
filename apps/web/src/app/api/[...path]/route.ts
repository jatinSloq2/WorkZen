import type { NextRequest } from 'next/server';

const apiOrigin = process.env.API_ORIGIN ?? 'http://localhost:4000';

async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  const headers = new Headers(req.headers);
  headers.delete('host');
  headers.delete('connection');
  headers.delete('content-length');
  headers.set('x-forwarded-host', req.nextUrl.host);
  headers.set('x-forwarded-proto', req.nextUrl.protocol.replace(':', ''));

  // The visitor's address, for the API's limits. Whatever a browser sent under these names goes.
  headers.delete('x-client-ip');
  headers.delete('x-proxy-secret');
  const secret = process.env.PROXY_SHARED_SECRET;
  const visitor = req.headers.get('cf-connecting-ip');
  if (secret && visitor) {
    headers.set('x-client-ip', visitor);
    headers.set('x-proxy-secret', secret);
  }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const upstream = await fetch(`${apiOrigin}${pathname}${search}`, {
    method: req.method,
    headers,
    body: hasBody ? await req.arrayBuffer() : undefined,
    redirect: 'manual',
    cache: 'no-store',
  });

  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.delete('content-encoding');
  responseHeaders.delete('content-length');

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export {
  proxy as GET,
  proxy as POST,
  proxy as PUT,
  proxy as PATCH,
  proxy as DELETE,
  proxy as OPTIONS,
};