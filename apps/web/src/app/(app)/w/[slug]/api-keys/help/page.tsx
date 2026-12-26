import type { Metadata } from 'next';
import { HelpScreen } from '@/features/api-keys/help-screen';

export const metadata: Metadata = { title: 'Using the API' };

export default function ApiHelpPage() {
  return <HelpScreen />;
}
