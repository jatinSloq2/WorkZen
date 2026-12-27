import { Title } from '@/components/hero/motion';
import { Deco } from '@/components/hero/random';
import { Cta } from './endmatter';
import { Reveal } from '@/components/animations/reveal';
import { docs, type DocId } from '@/content/pages';

type Doc = { title: string; intro: string; draft?: boolean; sections: [string, string][] };

export function Article({ id, content }: { id?: DocId; content?: Doc }) {
  const doc: Doc = content ?? docs[id!];
  const words = doc.sections.flat().join(' ').split(/\s+/).length;
  const legal = id === 'privacy' || id === 'terms' || id === 'cookies';
  return (
    <main id="main" className="wrap">
      <div aria-hidden className="progress" />
      <header className="hero text-center">
        <Deco />
        <div className="relative">
          <h1 className="display mx-auto max-w-4xl text-(length:--text-display) leading-[1.05] text-balance">
            <Title text={doc.title} />
          </h1>
          <p className="rise mx-auto mt-6 max-w-2xl text-lg opacity-80">{doc.intro}</p>
          <p className="rise mt-3 font-mono text-sm text-(--accent)">
            {Math.max(1, Math.round(words / 200))} min read
          </p>
        </div>
      </header>
      {doc.draft && (
        <p className="panel mt-6 max-w-3xl border-(--accent)!">
          Draft for review. It is not yet a final legal statement.
        </p>
      )}
      <div className="lg:grid lg:grid-cols-[14rem_1fr] lg:items-start lg:gap-10">
        <nav aria-label="Contents" className="panel mt-10 lg:sticky lg:top-24">
          <p className="mb-2 font-bold">On this page</p>
          <ol className="space-y-1 text-sm">
            {doc.sections.map(([h], i) => (
              <li key={h}>
                <a href={`#s${i + 1}`} className="block py-1 hover:text-(--primary-text)">
                  {h}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <Reveal>
          <div className="mt-10 grid max-w-3xl">
            {doc.sections.map(([heading, text], i) => (
              <section
                key={heading}
                id={`s${i + 1}`}
                data-reveal
                className="scroll-mt-24 border-t border-(--line) py-8 target:border-(--primary)"
              >
                <h2 className="display text-2xl md:text-3xl">
                  {i + 1}. {heading}
                </h2>
                {text.split('\n').map((t) => (
                  <p key={t} className="mt-4 text-lg leading-8 opacity-80">
                    {t}
                  </p>
                ))}
              </section>
            ))}
          </div>
        </Reveal>
      </div>
      {!legal && <Cta title="Put the advice to work." />}
    </main>
  );
}
