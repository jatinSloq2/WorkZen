import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { Cta } from '@/components/sections/endmatter';
import { Finder } from '@/components/sections/interactive';

export const metadata = seo('Resources', 'Guides, templates and answers for teams.', '/resources');

export default function Page() {
  return (
    <Shell
      eyebrow="RESOURCES"
      title="Plan better, with less guesswork."
      intro="Guides, templates and answers for teams."
    >
      <Section eyebrow="BROWSE" title="Start here.">
        <Finder
          noun="resources"
          items={[
            { title: 'Guides', text: 'Run tasks, reviews and capacity well.', href: '/guides' },
            { title: 'Templates', text: 'Outlines you can copy.', href: '/templates' },
            { title: 'Blog', text: 'Short reads on teamwork.', href: '/blog' },
            { title: 'Help', text: 'Getting started and fixing problems.', href: '/help' },
            { title: 'FAQ', text: 'Searchable answers.', href: '/faq' },
            { title: 'Changelog', text: 'Release notes.', href: '/changelog' },
            { title: 'Integrations', text: 'Import, export and email.', href: '/integrations' },
            { title: 'Status', text: 'Service availability.', href: '/status' },
          ]}
        />
      </Section>
      <Cta title="Put it into practice." />
    </Shell>
  );
}
