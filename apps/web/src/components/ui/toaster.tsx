'use client';

import { useTheme } from 'next-themes';
import { Toaster as Sonner } from 'sonner';

/** Notifications float above the workspace: elevated surface, strong outline, hard shadow. */
export function Toaster() {
  const { resolvedTheme } = useTheme();
  return (
    <Sonner
      position="bottom-right"
      theme={resolvedTheme === 'light' ? 'light' : 'dark'}
      toastOptions={{
        classNames: {
          toast: '!rounded-card !border-2 !border-border-strong !shadow-neo-sm !font-sans',
        },
      }}
      style={
        {
          '--normal-bg': 'var(--elevated)',
          '--normal-text': 'var(--foreground)',
          '--normal-border': 'var(--border-strong)',
          '--success-bg': 'var(--elevated)',
          '--success-text': 'var(--foreground)',
          '--success-border': 'var(--success)',
          '--error-bg': 'var(--elevated)',
          '--error-text': 'var(--foreground)',
          '--error-border': 'var(--danger)',
        } as React.CSSProperties
      }
    />
  );
}
