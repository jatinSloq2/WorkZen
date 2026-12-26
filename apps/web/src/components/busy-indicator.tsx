'use client';

import { Loader2 } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { busy } from '@/lib/busy';

const server = { pending: 0, message: '' };

/** A top bar while requests run, a note when they are slow, and the blocking overlay. */
export function BusyIndicator() {
  const { pending, message } = useSyncExternalStore(busy.subscribe, busy.get, () => server);
  const working = pending > 0 || message !== '';
  const [stage, setStage] = useState(0);

  useEffect(() => {
    if (!working) return setStage(0);
    // Quick requests show nothing, so the screen does not flicker.
    const show = setTimeout(() => setStage(1), 250);
    const slow = setTimeout(() => setStage(2), 5000);
    return () => {
      clearTimeout(show);
      clearTimeout(slow);
    };
  }, [working]);

  return (
    <>
      {stage > 0 && (
        <div aria-hidden className="fixed inset-x-0 top-0 z-[100] h-1 overflow-hidden">
          <div className="h-full w-1/3 animate-[busy_1.1s_ease-in-out_infinite] bg-primary" />
        </div>
      )}
      {stage === 2 && !message && (
        <p role="status" className="fixed bottom-4 left-1/2 z-[100] flex -translate-x-1/2 items-center gap-2 rounded-button border-2 border-border-strong bg-surface px-4 py-2 text-sm font-semibold whitespace-nowrap">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Still working, please wait…
        </p>
      )}
      {message && (
        <div role="status" className="fixed inset-0 z-[99] grid place-content-center justify-items-center gap-3 bg-background/90">
          <Loader2 className="size-8 animate-spin" aria-hidden />
          <p className="font-semibold">{message}</p>
          {stage === 2 && <p className="text-sm text-muted-foreground">The server is taking longer than usual.</p>}
        </div>
      )}
    </>
  );
}
