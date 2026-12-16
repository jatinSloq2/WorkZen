import type { Metadata } from 'next';
import { TimeOffScreen } from '@/features/time-off/time-off-screen';

export const metadata: Metadata = { title: 'Time off' };

export default function TimeOffPage() {
  return <TimeOffScreen />;
}
