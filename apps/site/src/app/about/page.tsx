import type { Metadata } from 'next';
import { Placeholder } from '@/components/ui/placeholder';

export const metadata: Metadata = { title: 'About' };

export default function Page() {
  return <Placeholder title="About" />;
}
