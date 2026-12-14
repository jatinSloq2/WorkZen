import type { Metadata } from 'next';
import { Suspense } from 'react';
import { MembersScreen } from './members-screen';

export const metadata: Metadata = { title: 'Members' };

export default function MembersPage() {
  return (
    <Suspense>
      <MembersScreen />
    </Suspense>
  );
}
