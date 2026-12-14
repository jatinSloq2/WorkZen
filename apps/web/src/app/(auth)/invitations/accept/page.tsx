import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AcceptInvitation } from './accept-invitation';

export const metadata: Metadata = { title: 'Join a workspace' };

export default function AcceptInvitationPage() {
  return (
    <Suspense>
      <AcceptInvitation />
    </Suspense>
  );
}
