'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { AppShell } from '@/components/navigation/app-shell';
import { Button } from '@/components/ui/button';
import { useMe } from '@/features/auth/hooks';

/** Everything in this group needs a session. The API still checks it on every request. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: user, isPending, isError, refetch } = useMe();

  useEffect(() => {
    if (user === null) {
      router.replace(pathname === '/' ? '/login' : `/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [user, router, pathname]);

  if (isError) {
    return (
      <div className="grid min-h-dvh place-items-center p-6">
        <EmptyState
          title="We couldn’t load your account"
          description="Check your connection and try again."
          action={<Button onClick={() => refetch()}>Try again</Button>}
        />
      </div>
    );
  }
  if (isPending || !user) return <LoadingState className="min-h-dvh" />;
  return <AppShell>{children}</AppShell>;
}
