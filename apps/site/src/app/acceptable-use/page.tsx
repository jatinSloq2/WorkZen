import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { policySections } from '@/content/deep';

export const metadata = seo(
  'Acceptable use',
  'What is not allowed when using Workhuddle, and what happens if it occurs.',
  '/acceptable-use',
);

const hero = (
  <header className="wrap pt-16">
    <h1 className="display rise text-[clamp(2.8rem,7vw,6rem)] leading-[0.95]">
      Use it <span className="mark">fairly.</span>
    </h1>
    <p className="mt-5 max-w-2xl text-xl leading-9 opacity-80">
      What is not allowed when using Workhuddle, and what happens if it occurs.
    </p>
  </header>
);

export default function Page() {
  return (
    <Shell
      hero={hero}
      eyebrow="Acceptable use"
      title="Acceptable use"
      intro="What is not allowed when using Workhuddle, and what happens if it occurs."
    >
      <div className="wrap pt-12">
        {policySections.map(([title, paragraphs], i) => (
          <section
            key={title}
            data-reveal
            className="grid gap-4 border-t-2 border-(--line) py-10 md:grid-cols-[1fr_2fr]"
          >
            <h2 className="display text-3xl md:sticky md:top-28 md:self-start">
              <span className="mr-3 text-(--primary-text)">{i + 1}</span>
              {title}
            </h2>
            <div className="space-y-4 text-lg leading-8 opacity-85">
              {paragraphs.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Shell>
  );
}
