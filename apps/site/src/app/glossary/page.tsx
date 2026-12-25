import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Lexicon } from '@/components/sections/unique';

export const metadata = seo(
  'Glossary',
  'Plain meanings for the words used in Workhuddle and team planning.',
  '/glossary',
);

const hero = (
  <header className="wrap pt-16 text-center [&>p]:mx-auto">
    <h1 className="display rise text-[clamp(2.8rem,7vw,6rem)] leading-[0.95]">Words, explained.</h1>
    <p className="mt-5 max-w-2xl text-xl leading-9 opacity-80">
      Plain meanings for the words used in Workhuddle and team planning.
    </p>
  </header>
);

export default function Page() {
  return (
    <Shell
      hero={hero}
      eyebrow="Glossary"
      title="Glossary"
      intro="Plain meanings for the words used in Workhuddle and team planning."
    >
      <Lexicon />
    </Shell>
  );
}
