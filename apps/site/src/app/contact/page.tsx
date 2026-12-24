import Link from 'next/link';
import { seo } from '@/lib/seo/meta';
import { ContactForm } from '@/components/forms/contact-form';

export const metadata = seo(
  'Contact',
  'Contact the Workzen team about sales, support or security.',
  '/contact',
);

export default function Page() {
  return (
    <main id="main" className="wrap grid gap-10 pt-14 lg:grid-cols-2 lg:pt-24">
      <div>
        <h1 className="display rise text-(length:--text-display) leading-none">Talk to us.</h1>
        <p className="mt-6 text-lg opacity-80">
          Questions about your team’s setup or plans? Send us a message.
        </p>
      </div>
      <ContactForm />
      <ul className="grid gap-4 md:grid-cols-3 lg:col-span-2">
        {[
          ['Product help', 'Read common answers first.', '/help'],
          ['Security report', 'How to report a weakness.', '/security'],
          ['Common questions', 'Search the FAQ.', '/faq'],
        ].map(([name, text, href]) => (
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
