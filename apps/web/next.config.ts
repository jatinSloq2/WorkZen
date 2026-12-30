import type { NextConfig } from 'next';

const apiOrigin = process.env.API_ORIGIN ?? 'http://localhost:4000';

const config: NextConfig = {
  poweredByHeader: false,
  // Server components call the API directly (lib/server-api), so they need the same address.
  env: { API_ORIGIN: apiOrigin },
  transpilePackages: ['@work/shared'],
  // The browser only talks to this origin, so the session cookie is first-party
  // and no CORS setup is needed. The API still checks the Origin header.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          // Not a script policy: Next puts scripts in the page, so that needs nonces first.
          {
            key: 'Content-Security-Policy',
            value: "base-uri 'self'; object-src 'none'; frame-ancestors 'none'",
          },
        ],
      },
    ];
  },
};

export default config;
