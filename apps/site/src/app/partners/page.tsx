import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import Link from 'next/link';
import { Tabs } from '@/components/sections/unique';

export const metadata = seo(
  'Partners',
  'For consultants, agencies and tool makers who want to work with Workhuddle.',
  '/partners',
);

const hero = (
  <header className="wrap pt-16">
    <h1 className="display rise text-[clamp(2.8rem,7vw,6rem)] leading-[0.95]">
      Grow this <span className="mark">with us.</span>
    </h1>
    <p className="mt-5 max-w-2xl text-xl leading-9 opacity-80">
      For consultants, agencies and tool makers who want to work with Workhuddle.
    </p>
  </header>
);

export default function Page() {
  return (
    <Shell
      hero={hero}
      eyebrow="Partners"
      title="Partners"
      intro="For consultants, agencies and tool makers who want to work with Workhuddle."
    >
      <Section eyebrow="WHO" title="Three ways to work together.">
        <Tabs
          items={[
            [
              'Consultants',
              'You help teams change how they plan and follow work, and need a tool that supports the habits you teach.',
              [
                'Set up projects, roles and stages with clients',
                'Run weekly reviews from real task data',
                'Tell us where teams get stuck',
              ],
            ],
            [
              'Agencies',
              'You run many client jobs with one group of people and have learned what keeps dates honest.',
              [
                'Keep one project per client job',
                'Check capacity before promising',
                'Share the routines that work',
              ],
            ],
            [
              'Tool makers',
              'Your product is part of how teams work, and a connection with Workhuddle would save them effort.',
              [
                'Describe the job your shared users do',
                'Say what information should move',
                'No public integration programme exists yet',
              ],
            ],
          ]}
        />
      </Section>
      <Section eyebrow="HOW" title="What to expect.">
        <div className="max-w-3xl space-y-5 text-lg leading-8 opacity-85">
          <p>
            There is no published partner programme, commission, certification or directory. We
            would rather say so than suggest terms that do not exist.
          </p>
          <p>
            A first message should cover who you serve, what you have in mind and what you would
            need from us. A concrete example of a client or user problem is the most useful thing
            you can send.
          </p>
          <p>
            Any arrangement would be agreed in writing before either side describes it publicly.
            Please do not use our name in a way that suggests an existing partnership.
          </p>
        </div>
        <Link href="/contact" className="btn btn-primary mt-8">
          Start a conversation
        </Link>
      </Section>
    </Shell>
  );
}
