import { Suspense } from 'react';
import { MailScreen } from '@/features/platform/mail-screen';

export default function Page() {
  return (
    <Suspense>
      <MailScreen />
    </Suspense>
  );
}
