import type { Metadata } from 'next';
import { Hero } from '@/components/hero/hero';

export const metadata: Metadata = {
  title: { absolute: 'Workzen | Turn work into progress' },
  description: 'One workspace to organize projects, coordinate teams and manage responsibilities.',
};

export default function Page() {
  return (
    <main id="main">
      <Hero />
    </main>
  );
}
