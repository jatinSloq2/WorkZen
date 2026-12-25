import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { Onboarding } from '@/components/sections/unique';
import { Cta } from '@/components/sections/cta';

export const metadata = seo(
  'Getting started',
  'A detailed path from a new workspace to your first weekly review.',
  '/getting-started',
);

const hero = (
  <header className="wrap pt-16 md:pl-20">
    <h1 className="display rise text-[clamp(2.8rem,7vw,6rem)] leading-[0.95]">Your first week.</h1>
    <p className="mt-5 max-w-2xl text-xl leading-9 opacity-80">
      A detailed path from a new workspace to your first weekly review.
    </p>
  </header>
);

export default function Page() {
  return (
    <Shell
      hero={hero}
      eyebrow="Getting started"
      title="Getting started"
      intro="A detailed path from a new workspace to your first weekly review."
    >
      <Section eyebrow="YOUR FIRST WEEK" title="Six steps.">
        <Onboarding />
      </Section>
      <Cta title="Start with step one." />
    </Shell>
  );
}
