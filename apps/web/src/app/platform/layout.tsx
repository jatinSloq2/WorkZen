import type { Metadata } from 'next';
import { PlatformShell } from '@/features/platform/platform-shell';

export const metadata: Metadata = { title: 'Platform staff', robots: { index: false, follow: false } };

/** Its own layout and header: nothing from the normal app navigation is shown here. */
export default function PlatformLayout({ children }: { children: React.ReactNode }) {
  return <PlatformShell>{children}</PlatformShell>;
}
