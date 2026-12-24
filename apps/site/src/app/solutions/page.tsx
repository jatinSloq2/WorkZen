import { TeamPicker } from '@/components/sections/team-tools';
import { FeatureHero } from '@/components/sections/feature-hero';
import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { solutions } from '@/content/routes';
import { solutionPages } from '@/content/solutions';

export const metadata = seo(
  'Solutions',
  'How different teams use Workzen to keep ownership clear.',
  '/solutions',
);

export default function Page() {
  return (
    <Shell
      hero={
        <FeatureHero
          id="all"
          title="Built around how your team works."
          intro="See how software, marketing, operations and other teams can plan and follow their work in Workzen."
        />
      }
      eyebrow="SOLUTIONS"
      title="Built around how your team works."
      intro="Pick a page to see the problem it addresses and where it helps."
    >
      <Section eyebrow="ALL" title="Pick your team.">
        <TeamPicker
          teams={Object.entries(solutions).map(([slug, name]) => ({
            slug,
            name,
            ...solutionPages[slug as keyof typeof solutions]!,
          }))}
        />
      </Section>
    </Shell>
  );
}
