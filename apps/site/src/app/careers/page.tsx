import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { Habits, Journey, RoleBoard } from '@/components/sections/career-board';
import { Faq } from '@/components/sections/endmatter';
import { MessageForm } from '@/components/forms/apply-form';
import { areas } from '@/content/company-pages';

export const metadata = seo(
  'Careers',
  'Open roles at Workhuddle, how we work, how hiring runs and how to apply.',
  '/careers',
);

const hero = (
  <header className="wrap grid items-center gap-12 pt-14 lg:grid-cols-[3fr_2fr] lg:pt-24">
    <div>
      <h1 className="display rise text-[clamp(2.8rem,6.5vw,6rem)] leading-[0.95]">
        Build calmer <span className="mark">ways to work.</span>
      </h1>
      <p className="mt-6 max-w-xl text-xl leading-9 opacity-80">
        See how we work, what hiring looks like and how to introduce yourself.
      </p>
    </div>
    <RoleBoard />
  </header>
);

export default function Page() {
  return (
    <Shell hero={hero} eyebrow="CAREERS" title="Careers" intro="Work with us.">
      <Section eyebrow="HOW WE WORK" title="Five habits.">
        <Habits />
      </Section>
      <Section eyebrow="HIRING" title="Four steps, no puzzles.">
        <Journey />
      </Section>
      <Section eyebrow="AREAS" title="Where you could fit.">
        <ul className="border-b-2 border-(--line)">
          {areas
            .filter(([group]) => group === 'Areas')
            .map(([, title, text]) => (
              <li
                key={title}
                data-reveal
                className="grid gap-2 border-t-2 border-(--line) py-7 md:grid-cols-[1fr_2fr]"
              >
                <h3 className="display text-3xl">{title}</h3>
                <p className="text-lg leading-8 opacity-80">{text}</p>
              </li>
            ))}
        </ul>
      </Section>
      <div id="apply" className="scroll-mt-24">
        <Section eyebrow="APPLY" title="Tell us about you.">
          <MessageForm kind="Careers" />
        </Section>
      </div>
      <Faq items={areas.filter(([group]) => group === 'Applying').map(([, q, a]) => [q, a])} />
    </Shell>
  );
}
