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
        <h1 className="text-(length:--text-display) leading-none font-extrabold">Talk to us.</h1>
        <p className="mt-6 text-lg opacity-80">
          Questions about your team’s setup or plans? Send us a message.
        </p>
      </div>
      <ContactForm />
    </main>
  );
}
