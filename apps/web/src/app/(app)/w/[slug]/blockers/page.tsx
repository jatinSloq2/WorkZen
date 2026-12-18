import type { Metadata } from 'next';
import { BlockersScreen } from '@/features/accountability/blockers-screen';

export const metadata: Metadata = { title: 'Blockers' };

export default function Page() {
  return <BlockersScreen />;
}
