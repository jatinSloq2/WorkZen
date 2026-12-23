import type { Metadata } from 'next';
import { Dashboard } from '@/components/product-preview/dashboard';
import { Section } from '@/components/sections/section';
import { Tour, Day, Connected } from '@/components/sections/more';
import { Rails } from '@/components/navigation/rails';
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
      <Rails />
      <Hero />
      <Reveal>
        <Problem />
        <Features />
        <Section id="platform" eyebrow="TRY IT" title="Tick a task. Watch progress move.">
          <Dashboard />
        </Section>
        <div id="tour" className="scroll-mt-24"><Tour /></div>
        <Workflow />
        <Day />
        <div id="workload" className="scroll-mt-24"><Workload /></div>
        <Connected />
        <Closing />
      </Reveal>
    </main>
  );
}
