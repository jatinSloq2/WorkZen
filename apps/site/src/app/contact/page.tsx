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
          Sales, support, security or feedback. Pick a topic so it reaches the right person.
        </p>
        <ol className="mt-8 space-y-3">
          {[
            'Send your message with a topic.',
            'We read it and match it to the right person.',
            'The reply comes to the email you give us.',
          ].map((step, i) => (
            <li
              key={step}
              className="panel rise flex gap-4"
              style={{ animationDelay: `${i * 120}ms` }}
            >
              <span className="display text-2xl text-(--accent)">{i + 1}</span>
              {step}
            </li>
          ))}
        </ol>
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
