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
];
const faq = [
  ['What is Workzen?', 'A workspace to organize projects, coordinate teams and keep responsibilities clear.'],
  ['Who is it for?', 'Teams that need to see who owns what, such as software, product, marketing and operations teams.'],
  ['Is the preview on this page real data?', 'No. Every preview uses made-up demo data.'],
  ['How much does it cost?', 'Pricing has not been published yet.'],
];
const faces = ['rotateY(0deg)', 'rotateY(90deg)', 'rotateY(180deg)', 'rotateY(270deg)', 'rotateX(90deg)', 'rotateX(-90deg)'];

export function Closing() {
  const loop = Object.entries(cases);
  return (
    <>
      <Section eyebrow="USE CASES" title="Built around how your team works.">
        <ul className="flex snap-x gap-4 overflow-x-auto pb-4">
          {loop.map(([, [slug, text]]) => (
            <li key={slug} data-reveal className="w-72 shrink-0 snap-start">
              <Link href={`/solutions/${slug}`} className="panel block h-full transition-transform hover:-translate-y-2 hover:shadow-(--shadow-neo)">
                <h3 className="text-lg font-bold">{solutions[slug]}</h3>
                <p className="mt-2 opacity-75">{text}</p>
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <Section eyebrow="PRICING" title="Plans are on the way.">
        <div data-reveal className="panel flex flex-wrap items-center justify-between gap-4 border-2! p-8! shadow-(--shadow-neo)">
          <p className="max-w-xl text-lg">Prices are not published yet. Ask us what your team needs.</p>
          <Link href="/contact" className="btn">Contact us</Link>
        </div>
      </Section>

      <Section id="faq" eyebrow="FAQ" title="Questions, answered.">
        <div className="max-w-3xl space-y-3">
          {faq.map(([q, a]) => (
            <details key={q} data-reveal className="panel">
              <summary className="min-h-11 cursor-pointer content-center font-bold">{q}</summary>
              <p className="pt-2 opacity-80">{a}</p>
            </details>
          ))}
        </div>
      </Section>

      <section className="wrap pt-(--space-section)">
        <div data-reveal className="grid items-center gap-10 overflow-hidden rounded-(--radius-panel) border-2 border-(--primary) bg-(--surface) p-8 md:grid-cols-[1fr_16rem] md:p-14">
          <div>
            <h2 className="text-(length:--text-display) leading-none font-extrabold text-balance">Bring your team’s work into focus.</h2>
            <p className="mt-4 text-lg opacity-80">One connected workspace to plan, collaborate and deliver with clarity.</p>
            <div className="mt-8 flex flex-wrap gap-4">
              <Link href="/signup" className="btn btn-primary">Get started</Link>
              <Link href="/features" className="btn">Explore features</Link>
            </div>
          </div>
          <div aria-hidden className="mx-auto grid h-56 place-items-center [perspective:700px]">
            <div className="cube relative size-32 [transform-style:preserve-3d]">
              {faces.map((f) => <span key={f} className="absolute inset-0 grid place-items-center border-2 border-(--primary) bg-(--background)/80 text-5xl font-black text-(--primary-text)" style={{ transform: `${f} translateZ(4rem)` }}>W</span>)}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
