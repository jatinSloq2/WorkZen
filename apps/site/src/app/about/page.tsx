import { seo } from '@/lib/seo/meta';
import { Cards, Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { Cta } from '@/components/sections/cta';
import { Stats } from '@/components/sections/extras';
import { team } from '@/content/team';

export const metadata = seo(
  'About',
  'Workzen is one workspace for planning work, naming owners and seeing progress.',
  '/about',
);

export default function Page() {
  return (
    <Shell
      eyebrow="ABOUT"
      title="Work should be easy to see."
      intro="Workzen is one workspace for planning work, naming owners and seeing progress."
    >
      <Section eyebrow="WHY" title="The problem we care about.">
        <Cards
          items={[
            {
              title: 'Scattered work',
              text: 'Plans in one place and updates in another leave people guessing.',
            },
            { title: 'Unclear ownership', text: 'Work without one named owner tends to wait.' },
            {
              title: 'Late surprises',
              text: 'Blockers found at the deadline are expensive to fix.',
            },
          ]}
        />
      </Section>
      <Stats />
      <Section eyebrow="PEOPLE" title="Who is behind Workzen.">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {team.map((person) => (
            <li key={person.role} data-reveal className="panel lift p-6!">
              <span
                aria-hidden
                className="display grid size-16 place-items-center rounded-full border-2 border-(--line) text-2xl"
              >
                {(person.name || person.role)[0]}
              </span>
              <p className="mt-4 font-mono text-sm text-(--accent)">{person.role}</p>
              <h3 className="display text-2xl">{person.name || 'Name to be added'}</h3>
              {person.bio && <p className="mt-2">{person.bio}</p>}
              <p className="mt-2 opacity-75">{person.owns}</p>
            </li>
          ))}
        </ul>
      </Section>
      <Section eyebrow="PRINCIPLES" title="How we decide.">
        <Cards
          items={[
            { title: 'One owner', text: 'Every task should have a person answerable for it.' },
            {
              title: 'Visible, not watched',
              text: 'Show the state of work without surveilling people.',
            },
            { title: 'Honest claims', text: 'We describe what exists and label what is planned.' },
            { title: 'Plain screens', text: 'A new teammate should understand a page quickly.' },
            { title: 'Access by role', text: 'People see what their role and projects allow.' },
            {
              title: 'Usable everywhere',
              text: 'Layouts work with a keyboard, a phone and reduced motion.',
            },
          ]}
        />
      </Section>
      <Cta title="Help shape what comes next." />
    </Shell>
  );
}
