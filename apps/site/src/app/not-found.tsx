import Link from 'next/link';
import { LogoPlay } from '@/components/sections/logo-play';

export const metadata = { title: 'Page not found' };

const places = [
  ['Features', '/features', 'What you can do in Workhuddle'],
  ['Solutions', '/solutions', 'How different teams use it'],
  ['Help center', '/help', 'Common starting points'],
  ['Contact', '/contact', 'Tell us about a broken link'],
];

export default function NotFound() {
  return (
    <main id="main" className="wrap py-16 text-center lg:py-24">
      <div className="flex justify-center">
        <LogoPlay />
      </div>
      <p className="mt-6 font-mono text-sm text-(--accent)">Error 404</p>
      <h1 className="display mt-4 text-[clamp(2.6rem,6vw,5.25rem)] leading-none">
        This page isn’t here.
      </h1>
      <p className="mx-auto mt-6 max-w-xl text-lg opacity-80">
        The link may be old, or the address may have a typing mistake.
      </p>
      <Link href="/" className="btn btn-primary mt-8">
        Back to home
      </Link>
      <ul className="mt-16 grid gap-4 text-left sm:grid-cols-2 lg:grid-cols-4">
        {places.map(([name, href, text]) => (
          <li key={href}>
            <Link href={href!} className="panel lift block h-full">
              <h2 className="display text-2xl">{name}</h2>
              <p className="mt-2 opacity-75">{text}</p>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
