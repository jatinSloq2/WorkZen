import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { Cta } from '@/components/sections/cta';
import { ProductTour, Roster } from '@/components/sections/about-board';
import { beliefs } from '@/content/company-pages';

export const metadata = seo(
  'About',
  'What Workhuddle is, what is in the product, who looks after it and what we believe.',
  '/about',
);

const facts = [
  ['What it is', 'A workspace for planning and following team work'],
  ['Who it is for', 'Teams that need to see who owns what'],
  ['What is inside', 'Projects, tasks, workflows, blockers, workload and reports'],
  ['Pricing', 'Not published yet'],
];

const hero = (
  <header className="wrap pt-14 lg:pt-24">
    <p className="font-mono text-sm text-(--accent)">About Workhuddle</p>
    <h1 className="display rise mt-4 max-w-5xl text-[clamp(2.8rem,7.5vw,7rem)] leading-[0.95]">
      We make team work <span className="mark">easy to see.</span>
    </h1>
    <div className="mt-12 grid gap-10 lg:grid-cols-2">
      <p className="text-2xl leading-10">
        Work gets lost between chats, spreadsheets and memory. Workhuddle keeps the task, its owner and
        its progress in one place, so a team can answer “where are we?” without a meeting.
      </p>
      <dl className="border-b-2 border-(--line)">
        {facts.map(([term, value]) => (
          <div
            key={term}
            className="grid grid-cols-[9rem_1fr] gap-4 border-t-2 border-(--line) py-4"
          >
            <dt className="font-mono text-sm text-(--accent)">{term}</dt>
            <dd className="font-bold">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  </header>
);

export default function Page() {
  return (
    <Shell hero={hero} eyebrow="ABOUT" title="About" intro="About Workhuddle.">
      <Section eyebrow="THE PRODUCT" title="Four things it helps you do.">
        <p className="max-w-2xl text-lg opacity-80">Pick one and try the screen.</p>
      </Section>
      <ProductTour />
      <Section eyebrow="THE PEOPLE" title="Who looks after what.">
        <Roster />
      </Section>
      <Section eyebrow="WHAT WE BELIEVE" title="Five rules we build by.">
        <ol>
          {beliefs.map(([title, text], i) => (
            <li
              key={title}
              data-reveal
              className="grid gap-3 py-8 md:grid-cols-[6rem_1fr_1fr] md:items-baseline"
            >
              <span className="display text-6xl text-(--primary-text)">{i + 1}</span>
              <h3 className="display text-4xl">{title}</h3>
              <p className="text-lg leading-8 opacity-80">{text}</p>
            </li>
          ))}
        </ol>
      </Section>
      <Cta title="Help shape what comes next." />
    </Shell>
  );
}
