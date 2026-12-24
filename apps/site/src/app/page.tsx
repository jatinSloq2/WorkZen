import type { Metadata } from 'next';
import { seo, jsonLd, site } from '@/lib/seo/meta';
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

const description =
  'One workspace to organize projects, coordinate teams and manage responsibilities.';
const meta = seo('Task and project management for teams', description, '/');
const title = 'Workzen | Task and project management for teams';

export const metadata: Metadata = {
  ...meta,
  title: { absolute: title },
  openGraph: { ...meta.openGraph, title },
  twitter: { ...meta.twitter, title },
};

const ld = {
  '@graph': [
    {
      '@type': 'SoftwareApplication',
      name: 'Workzen',
      description,
      url: new URL('/', site).href,
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web',
    },
    {
      '@type': 'Organization',
      '@id': new URL('/#organization', site).href,
      name: 'Workzen',
      url: new URL('/', site).href,
      logo: new URL('/icon.svg', site).href,
    },
    {
      '@type': 'WebSite',
      name: 'Workzen',
      url: new URL('/', site).href,
      publisher: { '@id': new URL('/#organization', site).href },
    },
  ],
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
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(ld)} />
    </main>
  );
}
