import Link from 'next/link';
import { menus } from '@/content/nav';
import { Logo } from '@/components/ui/logo';

const columns: { label: string; links: [string, string][] }[] = [
  {
    label: 'Product',
    links: [
      ['Features', '/features'],
      ['Pricing', '/pricing'],
      ['Changelog', '/changelog'],
      ['Comparisons', '/compare'],
      ['Status', '/status'],
    ],
  },
  ...menus.slice(1),
  {
    label: 'Legal',
    links: [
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
                  <Link href={href} className="hover:text-(--primary-text)">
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
        <p className="text-sm opacity-70">© {new Date().getFullYear()} Workzen</p>
      </div>
    </footer>
  );
}
