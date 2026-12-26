'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as React from 'react';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { platformApi, platformKeys } from './api';

const NAV = [
  { href: '/platform', label: 'Organizations' },
  { href: '/platform/health', label: 'Service health' },
  { href: '/platform/usage', label: 'Usage' },
  { href: '/platform/audit', label: 'Audit' },
  { href: '/platform/email', label: 'Email' },
  { href: '/platform/plans', label: 'Plans' },
];

/** The same look as "page not found": the API answers 404 to anybody who is not staff, and so do we. */
function NotFound() {
  return (
    <div className="grid min-h-dvh place-items-center p-6">
      <EmptyState
        title="Page not found"
        description="This page does not exist."
        action={
          <Button asChild variant="secondary">
            <Link href="/">Go home</Link>
          </Button>
        }
      />
    </div>
  );
}

/**
 * The staff area frame. It asks the API who is looking (`/platform-admin/me`) before it shows
 * anything, and renders nothing but "not found" for non-staff. The API checks every request again.
 */
export function PlatformShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const client = useQueryClient();
  const me = useQuery({
    queryKey: platformKeys.me,
    queryFn: platformApi.me,
    retry: false,
    staleTime: 60_000,
  });

  if (me.isPending) return <LoadingState className="min-h-dvh" label="Checking access" />;
  if (me.isError) {
    const error = me.error;
    if (error instanceof ApiError && error.status === 404) return <NotFound />;
    const needsTwoFactor = error instanceof ApiError && error.status === 403;
    return (
      <div className="grid min-h-dvh place-items-center p-6">
        <div className="w-full max-w-md space-y-4">
          <Alert variant={needsTwoFactor ? 'warning' : 'error'}>
            <p className="font-semibold">
              {needsTwoFactor ? 'Two-factor sign-in required' : 'We could not open the staff area'}
            </p>
            <p>{error instanceof Error ? error.message : 'Try again.'}</p>
          </Alert>
          <Button
            variant="secondary"
            onClick={() => void client.invalidateQueries({ queryKey: platformKeys.me })}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-background">
      <a
        href="#platform-main"
        className="sr-only z-[60] rounded-button border-2 border-border-strong bg-primary px-3 py-2 font-semibold text-primary-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>
      <header className="border-b-4 border-warning bg-warning/15">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <div className="flex items-center gap-2 font-bold">
            <ShieldAlert className="size-5 text-warning" aria-hidden />
            <span>Platform staff area</span>
            <span className="rounded-button border border-warning/60 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide">
              {me.data.role}
            </span>
          </div>
          <p className="text-[13px] text-muted-foreground">
            Signed in as {me.data.email}. Every action here is recorded and visible to the affected
            customer.
          </p>
        </div>
        <nav aria-label="Platform" className="mx-auto flex max-w-[1400px] gap-1 px-4 sm:px-8">
          {NAV.map((item) => {
            const active =
              item.href === '/platform' ? pathname === '/platform' || pathname.startsWith('/platform/organizations') : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'rounded-t-button px-3 py-2 text-[13px] font-semibold focus-visible:outline focus-visible:outline-2',
                  active ? 'bg-background text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main id="platform-main" className="mx-auto w-full max-w-[1400px] space-y-6 px-4 py-6 sm:px-8">
        {children}
      </main>
    </div>
  );
}

/** Shared loading / error / retry frame for a platform query. */
export function QueryBoundary({
  query,
  children,
}: {
  query: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  children: React.ReactNode;
}) {
  if (query.isPending) return <LoadingState />;
  if (query.isError) {
    return (
      <Alert variant="error">
        <p>{query.error instanceof Error ? query.error.message : 'Something went wrong.'}</p>
        <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
          Try again
        </Button>
      </Alert>
    );
  }
  return <>{children}</>;
}
