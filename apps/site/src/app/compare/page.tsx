import { seo } from '@/lib/seo/meta';
import { Shell, Cards } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { compare } from '@/content/routes';

export const metadata = seo(
  'Comparisons',
  'Compare Workhuddle with Jira, Linear, Asana and Trello using the same checklist for setup, ownership, workflow and cost.',
  '/compare',
);

export default function Page() {
  return (
    <Shell
      eyebrow="COMPARE"
      title="Choose the tool that fits your team."
      intro="Use the same questions for every tool you try."
    >
      <Section eyebrow="COMPARISONS" title="Pick one.">
        <Cards
          items={Object.entries(compare).map(([slug, title]) => ({
            title,
            href: `/compare/${slug}`,
          }))}
        />
      </Section>
    </Shell>
  );
}
