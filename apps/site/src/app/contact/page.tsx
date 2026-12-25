import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { Connect } from '@/components/sections/connect';
import { Faq, Related } from '@/components/sections/endmatter';

export const metadata = seo(
  'Contact',
  'Message the Workhuddle team or book a meeting about sales, support or security.',
  '/contact',
);

export default function Page() {
  return (
    <Shell hero={<Connect />} eyebrow="CONTACT" title="Contact" intro="Talk to us.">
      <Section eyebrow="WHAT HAPPENS NEXT" title="Three simple steps.">
        <ol className="grid gap-4 md:grid-cols-3">
          {[
            'You send a message with the details.',
            'It is matched to the right person.',
            'We reply to the email you gave us.',
          ].map((step, i) => (
            <li key={step} data-reveal className="panel lift p-6!">
              <span className="display block text-5xl text-(--primary-text)">{i + 1}</span>
              <p className="mt-6 text-lg">{step}</p>
            </li>
          ))}
        </ol>
      </Section>
      <Faq
        items={[
          [
            'What should I include?',
            'Your team size, what you do today and what is not working. For a fault, add the time and what you saw.',
          ],
          [
            'Should I send passwords or files?',
            'Never send passwords. Describe the problem first.',
          ],
          [
            'What should a meeting cover?',
            'One or two real workflows from your team are more useful than a general tour.',
          ],
          [
            'How do I report a security issue?',
            'Choose Security as the topic and follow the steps on the Security page.',
          ],
        ]}
      />
      <Related
        title="Find an answer now."
        items={[
          { title: 'Help center', text: 'Setup and common problems.', href: '/help' },
          { title: 'FAQ', text: 'Searchable answers.', href: '/faq' },
          { title: 'Security', text: 'How accounts are protected.', href: '/security' },
        ]}
      />
    </Shell>
  );
}
