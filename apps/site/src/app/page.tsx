import type { Metadata } from 'next';
import { Hero } from '@/components/hero/hero';
import { Reveal } from '@/components/animations/reveal';
import { Problem } from '@/components/sections/problem';
import { Features } from '@/components/bento/features';
import { Workflow } from '@/components/sections/workflow';
import { Workload } from '@/components/sections/workload';
import { Closing } from '@/components/sections/closing';

export const metadata: Metadata = {
  title: { absolute: 'Workzen | Turn work into progress' },
  description: 'One workspace to organize projects, coordinate teams and manage responsibilities.',
};

export default function Page() {
  return (
    <main id="main">
      <Hero />
      <Reveal>
        <Problem />
        <Features />
        <Workflow />
        <Workload />
        <Closing />
      </Reveal>
    </main>
  );
}
