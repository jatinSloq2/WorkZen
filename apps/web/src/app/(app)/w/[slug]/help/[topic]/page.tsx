import type { Metadata } from 'next';
import { HelpTopic } from '@/features/help/help-screens';

export const metadata: Metadata = { title: 'Help' };

export default async function HelpTopicPage({ params }: { params: Promise<{ topic: string }> }) {
  const { topic } = await params;
  return <HelpTopic id={topic} />;
}
