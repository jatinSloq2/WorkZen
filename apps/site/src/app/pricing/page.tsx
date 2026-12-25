import { seo } from '@/lib/seo/meta';
import { Shell, Cards, Faq } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { ReadNext } from '@/components/sections/read-next';

export const metadata = seo(
  'Pricing and what is included',
  'Workhuddle prices are not published yet. See what the app includes today, how billing will be communicated and what to send us for an answer.',
  '/pricing',
);

export default function Page() {
  return (
    <Shell
      eyebrow="PRICING"
      title="Plans are on the way."
      intro="No plan prices are published yet. Here is what the app includes today and how to ask about your team."
    >
      <Section eyebrow="INCLUDED TODAY" title="What is in the app.">
        <Cards
          items={[
            { title: 'Plan', text: 'Projects, milestones, issues, custom workflows and recurring work.' },
            { title: 'Follow', text: 'Blockers, daily updates, search and notifications.' },
            { title: 'Balance', text: 'Workload, time off, holidays and timesheets.' },
            { title: 'Control', text: 'Roles, two-factor sign-in, activity log, CSV import, data export and reports.' },
          ]}
        />
      </Section>
      <Section eyebrow="ASK US" title="Tell us these three things.">
        <Cards
          items={[
            { title: 'Team size', text: 'How many people will use the workspace.' },
            { title: 'Type of work', text: 'Projects, issues, recurring operations or a mix.' },
            { title: 'Current tools', text: 'What you use now and what is missing.', href: '/contact' },
          ]}
        />
      </Section>
      <Faq
        items={[
          ['How much does Workhuddle cost?', 'No paid plan prices are published yet.'],
          ['Is there a free plan?', 'No plans have been announced, including a free one.'],
          [
            'Will I be charged without notice?',
            'No. Before you are asked to pay, you will be shown the price, billing period, taxes where they apply, renewal terms and how to cancel.',
          ],
          ['Can I take my data with me?', 'Yes. The app includes data export.'],
        ]}
      />
      <ReadNext
        title="Before you decide"
        links={[
          ['All features', '/features'],
          ['Comparisons', '/compare'],
          ['Terms', '/terms'],
          ['Contact us', '/contact'],
        ]}
      />
    </Shell>
  );
}
