import type { Metadata } from 'next';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { RecurringPanel } from '@/features/recurring/recurring-panel';

export const metadata: Metadata = { title: 'Recurring tasks' };

export default function RecurringPage() {
  return (
    <PageContainer>
      <PageHeader title="Recurring tasks" description="Every recurring task you can manage, across projects." />
      <RecurringPanel />
    </PageContainer>
  );
}
