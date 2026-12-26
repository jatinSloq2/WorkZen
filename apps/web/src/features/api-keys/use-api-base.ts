'use client';

import { useEffect, useState } from 'react';

/**
 * Where scripts send requests. NEXT_PUBLIC_API_URL is the API's own address, if it was set at
 * build time. Otherwise the web app's address, which forwards /api to the API.
 */
export function useApiBase(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
  const [origin, setOrigin] = useState(configured ?? '');
  // After mount, so the server and the first browser render match.
  useEffect(() => {
    if (!configured) setOrigin(window.location.origin);
  }, [configured]);
  return `${origin}/api/public/v1`;
}
