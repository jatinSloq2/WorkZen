import { seo } from '@/lib/seo/meta';
import { Shell, Cards, Faq } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';

export const metadata = seo(
  'Pricing',
  'Workhuddle pricing is not published yet. Tell us your team size, type of work and current tools, and ask what you need.',
  '/pricing',
);

export default function Page() {
  return (
    <Shell
      eyebrow="PRICING"
      title="Plans are on the way."
      intro="Prices are not published yet. Tell us about your team and ask what you need."
    >
      <Section eyebrow="BEFORE YOU ASK" title="Tell us these three things.">
        <Cards
          items={[
            { title: 'Team size', text: 'How many people will use the workspace.' },
            { title: 'Type of work', text: 'Projects, issues, recurring operations or a mix.' },
            { title: 'Current tools', text: 'What you use now and what is missing.' },
          ]}
        />
      </Section>
      <Faq
        items={[
          ['Is there a free plan?', 'This has not been announced.'],
          ['How will billing work?', 'Billing terms will be published with the plans.'],
        ]}
      />
    </Shell>
  );
}
