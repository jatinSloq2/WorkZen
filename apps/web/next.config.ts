import type { NextConfig } from 'next';

const apiOrigin = process.env.API_ORIGIN ?? 'http://localhost:4000';

const config: NextConfig = {
  poweredByHeader: false,
  // Server components call the API directly (lib/server-api), so they need the same address.
  env: { API_ORIGIN: apiOrigin },
  transpilePackages: ['@work/shared'],
  // The browser only talks to this origin, so the session cookie is first-party
  // and no CORS setup is needed. The API still checks the Origin header.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ];
  },
};

export default config;
