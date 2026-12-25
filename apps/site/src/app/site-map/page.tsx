import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import Link from 'next/link';
const groups: [string, string[]][] = [
  [
    'Product',
    ['features', 'solutions', 'pricing', 'integrations', 'changelog', 'roadmap', 'compare', 'demo'],
  ],
  [
    'Learn',
    [
      'resources',
      'getting-started',
      'guides',
      'playbooks',
      'templates',
      'glossary',
      'blog',
      'help',
      'faq',
    ],
  ],
  ['Company', ['about', 'careers', 'contact', 'partners', 'brand']],
  [
    'Trust',
    [
      'trust',
      'security',
      'privacy',
      'terms',
      'cookies',
      'acceptable-use',
      'accessibility',
      'status',
    ],
  ],
];

export const metadata = seo(
  'Site map',
  'Every page on the Workhuddle website in one list: features, solutions, comparisons, guides, articles, company and legal pages.',
  '/site-map',
);

export default function Page() {
  return (
    <Shell
      eyebrow="SITE MAP"
      title="Find any page."
      intro="Every main page on this website in one place."
    >
      <Section eyebrow="PAGES" title="Browse.">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {groups.map(([group, pages]) => (
            <nav key={group} aria-label={group}>
              <h3 className="display mb-4 text-2xl">{group}</h3>
              <ul className="space-y-2">
                {pages.map((path) => (
                  <li key={path}>
                    <Link href={`/${path}`} className="capitalize hover:text-(--primary-text)">
                      {path.replaceAll('-', ' ')}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </Section>
    </Shell>
  );
}
