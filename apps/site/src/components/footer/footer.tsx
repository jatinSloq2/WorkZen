import Link from 'next/link';
import { menus } from '@/content/nav';
import { Logo } from '@/components/ui/logo';

const columns: { label: string; links: [string, string][] }[] = [
  {
    label: 'Product',
    links: [
      ['Features', '/features'],
      ['Pricing', '/pricing'],
      ['Integrations', '/integrations'],
      ['Changelog', '/changelog'],
      ['Roadmap', '/roadmap'],
      ['Comparisons', '/compare'],
      ['Book a demo', '/demo'],
    ],
  },
  menus[1]!,
  {
    label: 'Resources',
    links: [
      ['All resources', '/resources'],
      ['Blog', '/blog'],
      ['Getting started', '/getting-started'],
      ['Guides', '/guides'],
      ['Playbooks', '/playbooks'],
      ['Glossary', '/glossary'],
      ['Templates', '/templates'],
      ['Help center', '/help'],
      ['FAQ', '/faq'],
      ['Status', '/status'],
    ],
  },
  {
    label: 'Company',
    links: [
      ['About', '/about'],
      ['Careers', '/careers'],
      ['Contact', '/contact'],
      ['Partners', '/partners'],
      ['Brand', '/brand'],
      ['Site map', '/site-map'],
    ],
  },
  {
    label: 'Legal',
    links: [
      ['Trust center', '/trust'],
      ['Acceptable use', '/acceptable-use'],
      ['Privacy', '/privacy'],
      ['Terms', '/terms'],
      ['Cookies', '/cookies'],
      ['Security', '/security'],
      ['Accessibility', '/accessibility'],
    ],
  },
];

export function Footer() {
  return (
    <footer className="mt-(--space-section) border-t-2 border-(--line) bg-(--surface) py-12">
      <div className="wrap grid grid-cols-2 gap-8 md:grid-cols-5">
        {columns.map((c) => (
          <nav key={c.label} aria-label={c.label}>
            <h2 className="mb-3 font-bold">{c.label}</h2>
            <ul className="space-y-2 text-sm opacity-80">
              {c.links.map(([label, href]) => (
                <li key={href}>
                  <Link
                    href={href}
                    className="inline-block transition-all hover:translate-x-1 hover:text-(--primary-text)"
                  >
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="wrap mt-12 flex flex-wrap items-center justify-between gap-3">
        <Logo />
        <a href="#main" className="btn">
          Back to top ↑
        </a>
        <p className="text-sm opacity-70">© {new Date().getFullYear()} Workhuddle</p>
      </div>
    </footer>
  );
}
