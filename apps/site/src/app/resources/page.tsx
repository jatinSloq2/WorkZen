import { seo } from '@/lib/seo/meta';
import { Shell, Cards } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';

export const metadata = seo('Resources', 'Workzen: resources.', '/resources');

const items = ['Guides', 'Templates', 'Blog', 'Changelog', 'FAQ'].map((title) => ({
  title,
  href: `/${title.toLowerCase()}`,
}));

export default function Page() {
  return (
    <Shell
      eyebrow="RESOURCES"
      title="Plan better, with less guesswork."
      intro="Guides, templates and answers for teams."
    >
      <Section eyebrow="BROWSE" title="Start here.">
        <Cards items={[...items, { title: 'Help center', href: '/help' }]} />
      </Section>
    </Shell>
  );
}
