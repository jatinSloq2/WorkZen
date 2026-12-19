import type { Metadata } from 'next';
import { TimesheetScreen } from '@/features/accountability/timesheet-screen';

export const metadata: Metadata = { title: 'Timesheet' };

export default function Page() {
  return <TimesheetScreen />;
}
