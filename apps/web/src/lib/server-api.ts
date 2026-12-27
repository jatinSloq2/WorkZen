import { cookies } from 'next/headers';
import { cache } from 'react';
import type { ApiResponse, OrganizationSummaryDto } from '@work/shared';

const origin = process.env.API_ORIGIN ?? 'http://localhost:4000';

/**
 * A GET from a server component, as the signed-in person: their cookie is passed on and the API
 * checks it as usual. Returns null on any failure, and the browser then asks for itself.
 */
export async function serverApi<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${origin}/api/v1${path}`, {
      headers: { cookie: (await cookies()).toString() },
      cache: 'no-store',
      signal: AbortSignal.timeout(5_000),
    });
    const json = (await res.json()) as ApiResponse<T>;
    return res.ok && json.success ? json.data : null;
  } catch {
    return null;
  }
}

/** The workspace behind a slug. Asked once per server render. */
export const serverOrganization = cache(async (slug: string) => {
  const data = await serverApi<{ organizations: OrganizationSummaryDto[] }>('/organizations');
  return data?.organizations.find((o) => o.slug === slug) ?? null;
});
