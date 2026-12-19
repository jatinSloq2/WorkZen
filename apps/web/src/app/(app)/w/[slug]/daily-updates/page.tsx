import type { Metadata } from 'next';
import { DailyUpdatesScreen } from '@/features/accountability/daily-updates-screen';

export const metadata: Metadata = { title: 'Daily updates' };

export default function Page() {
  return <DailyUpdatesScreen />;
}
