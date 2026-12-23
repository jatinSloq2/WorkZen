import type { NextConfig } from 'next';

const app = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

const config: NextConfig = {
  // Sign in and sign up live in the product app.
  redirects: async () => [
    { source: '/login', destination: `${app}/login`, permanent: false },
    { source: '/signup', destination: `${app}/register`, permanent: false },
  ],
};

export default config;
