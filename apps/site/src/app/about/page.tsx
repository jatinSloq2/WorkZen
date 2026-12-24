import { seo } from '@/lib/seo/meta';
import { Shell, Cards } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';

export const metadata = seo('About', 'What Workzen is building and why.', '/about');

export default function Page() {
  return (
    <Shell
      eyebrow="ABOUT"
      title="Turn work into progress."
      intro="Workzen is a workspace for planning work, assigning responsibility and following it through."
    >
      <Section eyebrow="PRINCIPLES" title="What we design for.">
        <Cards
          items={[
            { title: 'Clear ownership', text: 'People should know what is theirs.' },
            { title: 'Honest progress', text: 'Status should come from the work itself.' },
            {
              title: 'Support over surveillance',
              text: 'Visibility is for helping teams, not watching people.',
            },
          ]}
        />
      </Section>
    </Shell>
  );
}
