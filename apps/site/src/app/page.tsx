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
import { Ribbon, Statement } from '@/components/sections/statement';
import { Walkthrough } from '@/components/sections/walkthrough';
import { Gallery } from '@/components/sections/gallery';
import { Control } from '@/components/sections/control';
import { Start } from '@/components/sections/start';

export const metadata: Metadata = {
  title: { absolute: 'Workzen | Turn work into progress' },
  description: 'One workspace to organize projects, coordinate teams and manage responsibilities.',
};

export default function Page() {
  return (
    <main id="main">
      <div aria-hidden className="progress" />
      <Rails />
      <Reveal>
        <Hero />
        <Ribbon />
        <Statement />
        <Problem />
        <Features />
        <Walkthrough />
        <Section id="platform" eyebrow="TRY IT" title="Tick a task. Watch progress move.">
          <Dashboard />
        </Section>
        <Gallery />
        <div id="tour" className="scroll-mt-24">
          <Tour />
        </div>
        <Workflow />
        <Day />
        <div id="workload" className="scroll-mt-24">
          <Workload />
        </div>
        <Control />
        <Connected />
        <Start />
        <Closing />
      </Reveal>
    </main>
  );
}
