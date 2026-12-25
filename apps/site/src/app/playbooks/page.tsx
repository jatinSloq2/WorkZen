import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { PlayDeck } from '@/components/sections/unique';
import { Cta } from '@/components/sections/cta';

export const metadata = seo(
  'Playbooks',
  'Routines for meetings, planning, delivery and people, with steps you can tick.',
  '/playbooks',
);

const hero = (
  <header className="wrap pt-16">
    <h1 className="display rise text-[clamp(2.8rem,7vw,6rem)] leading-[0.95]">
      Know what to <span className="mark">do next.</span>
    </h1>
    <p className="mt-5 max-w-2xl text-xl leading-9 opacity-80">
      Routines for meetings, planning, delivery and people, with steps you can tick.
    </p>
  </header>
);

export default function Page() {
  return (
    <Shell
      hero={hero}
      eyebrow="Playbooks"
      title="Playbooks"
      intro="Routines for meetings, planning, delivery and people, with steps you can tick."
    >
      <Section eyebrow="ROUTINES" title="Choose and tick.">
        <PlayDeck />
      </Section>
      <Cta title="Run it with your team." />
    </Shell>
  );
}
