import type { Metadata } from 'next';
import { WebhookHelpScreen } from '@/features/webhooks/help-screen';

export const metadata: Metadata = { title: 'Receiving webhooks' };

export default function WebhookHelpPage() {
  return <WebhookHelpScreen />;
}
