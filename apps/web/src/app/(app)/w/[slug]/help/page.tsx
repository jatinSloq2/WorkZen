import type { Metadata } from 'next';
import { HelpIndex } from '@/features/help/help-screens';

export const metadata: Metadata = { title: 'Help' };

export default function HelpPage() {
  return <HelpIndex />;
}
