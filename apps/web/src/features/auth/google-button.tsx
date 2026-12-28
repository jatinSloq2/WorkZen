'use client';

import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';

/** Shown only when the server has Google credentials. A full page load, not an API call. */
export function GoogleButton({ label, next = '/' }: { label: string; next?: string }) {
  const status = useQuery({
    queryKey: ['auth', 'google'],
    queryFn: () => api<{ enabled: boolean }>('/auth/google/status'),
    staleTime: Infinity,
  });
  if (!status.data?.enabled) return null;
  return (
    <Button asChild variant="secondary" className="w-full">
      <a href={`/api/v1/auth/google/start?next=${encodeURIComponent(next)}`}>{label}</a>
    </Button>
  );
}
