import { Start } from './start';
import { Deco, Title } from '@/components/hero/motion';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Reveal } from '@/components/animations/reveal';
import { Explorer } from './interactive';
import { Section } from './section';
import { features } from '@/content/routes';
import type { Page } from '@/content/features';

export function Shell({
  eyebrow,
  title,
  intro,
  children,
  hero,
}: {
  eyebrow: string;
  title: string;
  intro: string;
  children: ReactNode;
  hero?: ReactNode;
}) {
  return (
    <main id="main">
      {hero ?? (
        <header className="hero pb-8">
          <Deco kind="index" />
          <div className="rise wrap relative text-center">
            <p className="mb-3 font-mono text-sm font-semibold text-(--accent)">{eyebrow}</p>
            <h1 className="display mx-auto max-w-5xl text-(length:--text-display) leading-[1.02] text-balance">
              <Title text={title} />
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg opacity-80">{intro}</p>
            <div className="mt-8 flex flex-wrap justify-center gap-4">
              <Link href="/signup" className="btn btn-primary">
                Get started
              </Link>
              <Link href="/contact" className="btn">
                Contact us
              </Link>
            </div>
          </div>
        </header>
      )}
      <Reveal>{children}</Reveal>
    </main>
  );
}

export function Cards({ items }: { items: { title: string; text?: string; href?: string }[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((x) => {
        const body = (
          <>
            <h3 className="text-lg font-bold">{x.title}</h3>
            {x.text && <p className="mt-2 opacity-75">{x.text}</p>}
          </>
        );
        const cls = 'panel block h-full lift';
        return (
          <li key={x.title} data-reveal>
            {x.href ? (
              <Link href={x.href} className={cls}>
                {body}
              </Link>
            ) : (
              <div className={cls}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function Faq({ items }: { items: [string, string][] }) {
  return (
    <Section eyebrow="FAQ" title="Common questions.">
      <div className="max-w-3xl space-y-3">
        {items.map(([q, a]) => (
          <details key={q} className="panel">
            <summary className="min-h-11 cursor-pointer content-center font-bold">{q}</summary>
            <p className="pt-2 opacity-80">{a}</p>
          </details>
        ))}
      </div>
    </Section>
  );
}

/** Shared body for feature and solution detail pages. */
export function Detail({
  eyebrow,
  name,
  page,
  children,
  faq,
  hero,
}: {
  eyebrow: string;
  name: string;
  page: Page;
  children?: ReactNode;
  faq?: [string, string][];
  hero?: ReactNode;
}) {
  return (
    <Shell hero={hero} eyebrow={eyebrow} title={page.headline} intro={page.intro}>
      {children}
      <Section eyebrow="THE PROBLEM" title={page.problem}>
        {page.points.length > 0 && <Explorer items={page.points} />}
      </Section>
      <Section eyebrow="USE CASES" title="Where it helps.">
        <Cards items={page.uses.map((title) => ({ title }))} />
      </Section>
      <Section eyebrow="RELATED" title="Explore next.">
        <Cards
          items={page.related.map((id) => ({ title: features[id]!, href: `/features/${id}` }))}
        />
      </Section>
      <Faq
        items={
          faq ?? [
            [
              `Who can use ${name.toLowerCase()}?`,
              'Any team that wants clear ownership of its work.',
            ],
            ['What does it cost?', 'Pricing has not been published yet.'],
          ]
        }
      />
      <Start />
    </Shell>
  );
}
