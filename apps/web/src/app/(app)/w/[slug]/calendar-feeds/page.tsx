import type { Metadata } from 'next';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { CalendarFeedsCard } from '@/features/calendar-feeds/calendar-feeds-card';

export const metadata: Metadata = { title: 'Calendar feeds' };

export default function CalendarFeedsPage() {
  return (
    <PageContainer className="max-w-3xl">
      <PageHeader title="Calendar feeds" />
      <CalendarFeedsCard />
    </PageContainer>
  );
}
