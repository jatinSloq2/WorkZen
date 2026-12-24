import { UseCases, Related, Faq, Cta } from './endmatter';
import { Start } from './start';
import { Title } from '@/components/hero/motion';
import { Deco } from '@/components/hero/random';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Reveal } from '@/components/animations/reveal';
import { Explorer } from './interactive';
import { Section } from './section';
import { features } from '@/content/routes';
import { featurePages, type Page } from '@/content/features';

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
          <Deco />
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
      <UseCases title="Where it helps." items={page.uses} />
      <Related
        title="Works well with."
        items={page.related.map((id) => ({
          title: features[id]!,
          text: featurePages[id]!.intro,
          href: `/features/${id}`,
        }))}
      />
      <Start />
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
      <Cta title={`Put ${name.toLowerCase()} to work.`} />
    </Shell>
  );
}

export { Faq };
