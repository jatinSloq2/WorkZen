import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { LogoPlay } from './logo-play';
import Link from 'next/link';
import { solutions } from '@/content/routes';
import { Section } from './section';

const cases: [keyof typeof solutions, string][] = [
  ['software-development', 'Keep features, bugs and releases in one view.'],
  ['product-teams', 'Turn priorities into owned tasks.'],
  ['marketing', 'Track campaigns from draft to publish.'],
  ['operations', 'Make recurring responsibilities visible.'],
  ['agencies', 'Separate client work and see who is busy.'],
  ['startups', 'Stay aligned while plans change quickly.'],
  ['remote-teams', 'Share status without another meeting.'],
  ['small-businesses', 'Replace scattered spreadsheets with one shared list.'],
];
const faq = [
  [
    'What is Workhuddle?',
    'A workspace to organize projects, coordinate teams and keep responsibilities clear.',
  ],
  [
    'Who is it for?',
    'Teams that need to see who owns what, such as software, product, marketing and operations teams.',
  ],
  ['How much does it cost?', 'Pricing has not been published yet.'],
];
faq.push(
  ['Can I bring existing tasks?', 'The app includes CSV import.'],
  ['Can I get my data out?', 'The app includes data export.'],
  ['Can I add my own fields?', 'Yes, with custom fields.'],
);

export function Closing() {
  const loop = Object.entries(cases);
  return (
    <>
      <Section eyebrow="USE CASES" title="Built around how your team works.">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {loop.map(([, [slug, text]]) => (
            <li key={slug} data-reveal className="min-w-0">
              <Link
                href={`/solutions/${slug}`}
                className="panel block h-full transition-transform hover:-translate-y-2 hover:shadow-(--shadow-neo)"
              >
                <h3 className="text-lg font-bold">{solutions[slug]}</h3>
                <p className="mt-2 opacity-75">{text}</p>
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <Section eyebrow="PRICING" title="Plans are on the way.">
        <div
          data-reveal
          className="panel flex flex-wrap items-center justify-between gap-4 border-2! p-8! shadow-(--shadow-neo)"
        >
          <p className="max-w-xl text-lg">
            Prices are not published yet. Ask us what your team needs.
          </p>
          <Link href="/contact" className="btn">
            Contact us
          </Link>
        </div>
      </Section>

      <Section id="faq" eyebrow="FAQ" title="Questions, answered.">
        <Accordion type="multiple" className="max-w-3xl space-y-3">
          {faq.map(([q, a]) => (
            <AccordionItem key={q} value={q!} data-reveal className="panel">
              <AccordionTrigger className="min-h-11 font-bold" mark={<span aria-hidden>▾</span>}>
                {q}
              </AccordionTrigger>
              <AccordionContent className="pt-2 opacity-80">{a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </Section>

      <section className="wrap pt-(--space-section)">
        <div
          data-reveal
          className="grid items-center gap-10 overflow-hidden rounded-(--radius-panel) border-2 border-(--primary) bg-(--surface) p-8 md:grid-cols-[1fr_16rem] md:p-14"
        >
          <div>
            <h2 className="text-(length:--text-display) leading-none font-extrabold text-balance">
              Bring your team’s work into focus.
            </h2>
            <p className="mt-4 text-lg opacity-80">
              One connected workspace to plan, collaborate and deliver with clarity.
            </p>
            <div className="mt-8 flex flex-wrap gap-4">
              <Link href="/signup" className="btn btn-primary">
                Get started
              </Link>
              <Link href="/features" className="btn">
                Explore features
              </Link>
            </div>
          </div>
          <div className="mx-auto grid w-full h-56 place-items-center [perspective:700px]">
            <LogoPlay />
          </div>
        </div>
      </section>
    </>
  );
}
