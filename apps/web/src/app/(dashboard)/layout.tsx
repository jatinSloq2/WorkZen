'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Home, Loader2, LogOut, UserRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Logo } from '@/components/logo';
import { Button } from '@/components/ui/button';
import { authApi } from '@/features/auth/api';
import { ME_KEY, useMe } from '@/features/auth/hooks';
import { cn } from '@/lib/utils';

const nav = [
  { href: '/', label: 'Home', icon: Home },
  { href: '/profile', label: 'Profile', icon: UserRound },
];

function NavLinks({ className }: { className?: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className={cn('gap-1', className)}>
      {nav.map(({ href, label, icon: Icon }) => {
        const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex items-center gap-2.5 rounded-control px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring',
              active && 'bg-muted text-foreground',
            )}
          >
            <Icon className="size-4" aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { data: user, isPending, isError, refetch } = useMe();

  useEffect(() => {
    if (user === null) {
      router.replace(pathname === '/' ? '/login' : `/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [user, router, pathname]);

  async function signOut() {
    try {
      await authApi.logout();
    } finally {
      queryClient.setQueryData(ME_KEY, null);
      router.replace('/login');
    }
  }

  if (isError) {
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-center">
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            We couldn’t load your account. Check your connection and try again.
          </p>
          <Button onClick={() => refetch()}>Try again</Button>
        </div>
      </div>
    );
  }

  if (isPending || !user) {
    return (
      <div className="grid min-h-dvh place-items-center" role="status" aria-label="Loading">
        <Loader2 className="size-5 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[14rem_minmax(0,1fr)]">
      <aside className="hidden border-r border-border bg-surface p-4 md:block">
        <Logo className="mb-6 px-3 pt-1" />
        <NavLinks className="flex flex-col" />
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-border bg-surface px-4 py-2.5 sm:px-8">
          <Logo className="md:hidden" />
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden text-sm text-muted-foreground sm:inline">{user.name}</span>
            <Button variant="outline" size="sm" onClick={signOut}>
              <LogOut className="size-4" aria-hidden /> Sign out
            </Button>
          </div>
        </header>
        <NavLinks className="flex border-b border-border bg-surface px-3 py-1.5 md:hidden" />
        <main className="flex-1 p-4 sm:p-8">{children}</main>
      </div>
    </div>
  );
}
