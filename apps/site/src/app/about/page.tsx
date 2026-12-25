import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { Cta } from '@/components/sections/cta';
import { Stats } from '@/components/sections/extras';
import { Ribbon, Statement } from '@/components/sections/statement';
import { Story, Shift } from '@/components/sections/story';
import { Explorer } from '@/components/sections/interactive';
import { aboutShifts, aboutStory, beliefs } from '@/content/company-pages';
import { team } from '@/content/team';

export const metadata = seo(
  'About',
  'Why Workzen exists, how it works and what we believe about team work.',
  '/about',
);

export default function Page() {
  return (
    <Shell
      eyebrow="ABOUT"
      title="Work should be easy to see."
      intro="Workzen is one workspace for planning work, naming owners and seeing progress."
    >
      <Ribbon
        items={[
          'Clear ownership',
          'Honest progress',
          'Early blockers',
          'Balanced workload',
          'Plain screens',
        ]}
      />
      <Statement text="Most teams do not lack effort. They lack one honest place to see what is happening." />
      <Section eyebrow="OUR IDEA" title="Follow one request.">
        <Story chapters={aboutStory} />
      </Section>
      <Section eyebrow="WHAT CHANGES" title="Flip the switch.">
        <Shift items={aboutShifts} />
      </Section>
      <Section eyebrow="BELIEFS" title="How we decide.">
        <Explorer items={beliefs} />
      </Section>
      <Stats />
      <Section eyebrow="PEOPLE" title="Who looks after what.">
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {team.map((person, i) => (
            <li key={person.role} data-reveal className="tile panel lift p-6!">
              <i aria-hidden className={`tile-shape tile-shape-${i % 3}`} />
              <h3 className="display mt-20 text-2xl">{person.name || person.role}</h3>
              {person.name && <p className="font-mono text-sm text-(--accent)">{person.role}</p>}
              {person.bio && <p className="mt-2">{person.bio}</p>}
              <p className="mt-2 opacity-75">{person.owns}</p>
            </li>
          ))}
        </ul>
      </Section>
      <Cta title="Help shape what comes next." />
    </Shell>
  );
}
