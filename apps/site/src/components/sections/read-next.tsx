import Link from 'next/link';

export function ReadNext({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <nav aria-label={title} className="wrap py-12">
      <h2 className="display text-2xl">{title}</h2>
      <ul className="mt-4 space-y-2">
        {links.map(([label, href]) => (
          <li key={href}>
            <Link href={href} className="underline">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
