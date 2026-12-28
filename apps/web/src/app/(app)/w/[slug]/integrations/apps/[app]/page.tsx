import type { Metadata } from 'next';
import { IntegrationDetail } from '@/features/integrations/integration-detail';

export const metadata: Metadata = { title: 'Integration' };

export default async function IntegrationPage({ params }: { params: Promise<{ app: string }> }) {
  const { app } = await params;
  return <IntegrationDetail id={app} />;
}
