import Link from 'next/link';
import { Section } from './section';

/** Large ruled rows that fill with colour on hover. */
export function UseCases({ title, items }: { title: string; items: string[] }) {
  return (
    <Section eyebrow="USE CASES" title={title}>
      <ol className="border-b-2 border-(--line)">
        {items.map((item, i) => (
          <li key={item} data-reveal className="row border-t-2 border-(--line)">
            <span className="font-mono text-sm opacity-70">0{i + 1}</span>
            <span className="display text-2xl md:text-5xl">{item}</span>
          </li>
        ))}
      </ol>
    </Section>
  );
}

type Item = { title: string; text: string; href: string };

export function Related({ title, items }: { title: string; items: Item[] }) {
  return (
    <Section eyebrow="KEEP EXPLORING" title={title}>
      <ul className="grid gap-5 md:grid-cols-3">
        {items.map((item, i) => (
          <li key={item.href} data-reveal>
            <Link href={item.href} className="tile panel lift flex h-full flex-col p-7!">
              <i aria-hidden className={`tile-shape tile-shape-${i % 3}`} />
              <h3 className="display mt-20 text-3xl">{item.title}</h3>
              <p className="mt-3 line-clamp-3 opacity-75">{item.text}</p>
              <span className="mt-auto pt-6 font-bold text-(--primary-text)">Explore →</span>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function Faq({ items }: { items: [string, string][] }) {
  return (
    <section className="wrap grid gap-10 pt-(--space-section) lg:grid-cols-[2fr_3fr]">
      <div className="self-start lg:sticky lg:top-28">
        <p className="mb-3 font-mono text-sm font-semibold text-(--accent)">FAQ</p>
        <h2 className="display text-(length:--text-title) leading-tight">Questions, answered.</h2>
        <p className="mt-4 opacity-80">Something else on your mind?</p>
        <Link href="/contact" className="btn mt-5">
          Ask us
        </Link>
      </div>
      <div className="border-b border-(--line)">
        {items.map(([question, answer], i) => (
          <details key={question} open={i === 0} className="faq border-t border-(--line)">
            <summary className="flex cursor-pointer items-center justify-between gap-6 py-6">
              <span className="display text-xl md:text-2xl">{question}</span>
              <span aria-hidden className="faq-mark">
                +
              </span>
            </summary>
            <p className="rise max-w-2xl pb-7 text-lg leading-8 opacity-80">{answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function Cta({ title }: { title: string }) {
  return (
    <section className="wrap py-(--space-section)">
      <div data-reveal className="cta">
        <i aria-hidden />
        <i aria-hidden />
        <h2 className="display relative mx-auto max-w-3xl text-[clamp(2.2rem,5vw,4.5rem)] leading-none text-balance">
          {title}
        </h2>
        <p className="relative mx-auto mt-5 max-w-xl text-lg">
          Create a workspace, invite your team and give the first task an owner.
        </p>
        <div className="relative mt-8 flex flex-wrap justify-center gap-4">
          <Link href="/signup" className="btn btn-primary">
            Get started
          </Link>
          <Link href="/contact" className="btn">
            Contact us
          </Link>
        </div>
      </div>
    </section>
  );
}
