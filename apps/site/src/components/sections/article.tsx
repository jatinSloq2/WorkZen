import { Reveal } from '@/components/animations/reveal';
import { docs, type DocId } from '@/content/pages';

export function Article({ id }: { id: DocId }) {
  const doc = docs[id];
  return (
    <main id="main" className="wrap pt-14 lg:pt-24">
      <h1 className="max-w-3xl text-(length:--text-display) leading-[1.05] font-extrabold tracking-tight text-balance">{doc.title}</h1>
      <p className="mt-6 max-w-2xl text-lg opacity-80">{doc.intro}</p>
      {doc.draft && <p className="panel mt-6 max-w-3xl border-(--accent)!">Draft for review. It is not yet a final legal statement.</p>}
      <Reveal>
        <div className="mt-10 grid max-w-3xl gap-4">
          {doc.sections.map(([heading, text]) => (
            <section key={heading} data-reveal className="panel p-6!">
              <h2 className="text-xl font-bold">{heading}</h2>
              <p className="mt-2 leading-relaxed opacity-80">{text}</p>
            </section>
          ))}
        </div>
      </Reveal>
    </main>
  );
}
