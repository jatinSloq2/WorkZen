import type { Metadata } from 'next';
import { HolidaysScreen } from '@/features/holidays/holidays-screen';

export const metadata: Metadata = { title: 'Holidays' };

export default function HolidaysPage() {
  return <HolidaysScreen />;
}
