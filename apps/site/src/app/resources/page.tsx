import Link from 'next/link';
import { chapters } from '@/content/handbook';
import { seo } from '@/lib/seo/meta';
import { Cards, Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { Cta } from '@/components/sections/cta';
import { Finder } from '@/components/sections/interactive';
import { glossary, playbooks } from '@/content/support';

export const metadata = seo(
  'Resources',
  'Playbooks, checklists, guides, templates and answers to help teams plan work and keep ownership clear.',
  '/resources',
);

export default function Page() {
  return (
    <Shell
      eyebrow="RESOURCES"
      title="Plan better, with less guesswork."
      intro="Playbooks, checklists, guides and answers for teams."
    >
      <Section eyebrow="BROWSE" title="Start here.">
        <Finder
          noun="resources"
          items={[
            { title: 'Guides', text: 'Run tasks, reviews and capacity well.', href: '/guides' },
            { title: 'Templates', text: 'Outlines you can copy.', href: '/templates' },
            { title: 'Blog', text: 'Short reads on teamwork.', href: '/blog' },
            { title: 'Help center', text: 'Setup and troubleshooting.', href: '/help' },
            { title: 'FAQ', text: 'Searchable answers.', href: '/faq' },
            { title: 'Changelog', text: 'Release notes.', href: '/changelog' },
            { title: 'Integrations', text: 'Import, export and email.', href: '/integrations' },
            { title: 'Roadmap', text: 'What is planned.', href: '/roadmap' },
            { title: 'Status', text: 'Service availability.', href: '/status' },
          ]}
        />
      </Section>
      <Section eyebrow="HANDBOOK" title="Read by chapter.">
        <ol className="grid gap-x-10 md:grid-cols-2">
          {chapters.map((c, i) => (
            <li key={c.title} className="border-t border-(--line)">
              <Link href={`/guides#chapter-${i + 1}`} className="row">
                <span className="font-mono text-sm">{i + 1}</span>
                <span className="display text-2xl">{c.title}</span>
              </Link>
            </li>
          ))}
        </ol>
      </Section>
      <Section eyebrow="PLAYBOOKS" title="Ready to use this week.">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {playbooks.map(([kind, title, ...steps]) => (
            <li key={title} data-reveal className="panel lift p-6!">
              <p className="font-mono text-sm text-(--accent)">{kind}</p>
              <h3 className="display mt-1 text-2xl">{title}</h3>
              <ol className="mt-3 list-decimal space-y-1 pl-5 opacity-80">
                {steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </li>
          ))}
        </ul>
      </Section>
      <Section eyebrow="GLOSSARY" title="Shared language.">
        <Cards items={glossary.map(([title, text]) => ({ title, text }))} />
      </Section>
      <Cta title="Put it into practice." />
    </Shell>
  );
}
