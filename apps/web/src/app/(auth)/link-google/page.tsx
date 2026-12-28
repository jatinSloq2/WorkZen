'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';

/** Opened from the email. Linking needs a click, so a mail scanner cannot do it. */
export default function LinkGooglePage() {
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState<string>();

  async function link() {
    const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
    setState('busy');
    setError(undefined);
    try {
      await api('/auth/google/confirm', { method: 'POST', body: { token } });
      setState('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
      setState('idle');
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Link Google</h1>
      {error && <Alert variant="error">{error}</Alert>}
      {state === 'done' ? (
        <>
          <Alert variant="success">Google is linked. You can now sign in with it.</Alert>
          <Button asChild className="w-full">
            <Link href="/login">Go to sign in</Link>
          </Button>
        </>
      ) : (
        <Button className="w-full" loading={state === 'busy'} onClick={() => void link()}>
          Link Google to my account
        </Button>
      )}
    </div>
  );
}
