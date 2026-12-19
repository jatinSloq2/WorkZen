import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CancelReset } from './cancel-reset';

export const metadata: Metadata = { title: 'Cancel two-factor reset', robots: { index: false } };

export default function CancelTwoFactorResetPage() {
  return (
    <Suspense>
      <CancelReset />
    </Suspense>
  );
}
