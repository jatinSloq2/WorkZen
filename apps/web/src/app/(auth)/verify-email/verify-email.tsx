'use client';

import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { authApi } from '@/features/auth/api';

export function VerifyEmail() {
  const token = useSearchParams().get('token');
  const started = useRef(false);
  const verify = useMutation({ mutationFn: (t: string) => authApi.verifyEmail({ token: t }) });

  // The link works once, so make sure React's dev double-render does not spend it twice.
  useEffect(() => {
    if (token && !started.current) {
      started.current = true;
      verify.mutate(token);
    }
  }, [token, verify]);

  if (verify.isSuccess) {
    return (
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight">Email confirmed</h1>
          <p className="text-[13px] text-muted-foreground">
            Your account is ready. Sign in to get started.
          </p>
        </div>
        <Button asChild>
          <Link href="/login">Sign in</Link>
        </Button>
      </div>
    );
  }

  if (!token || verify.isError) {
    return (
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight">This link can’t be used</h1>
          <p className="text-[13px] text-muted-foreground">
            Confirmation links work once and expire after 24 hours. If you already confirmed, sign
            in. Otherwise sign in to get a new link.
          </p>
        </div>
        <Button asChild>
          <Link href="/login">Go to sign in</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 text-[13px] text-muted-foreground" role="status">
      <Loader2 className="size-4 animate-spin" aria-hidden /> Confirming your email…
    </div>
  );
}
