import { Cta } from '@/components/sections/endmatter';
import { TeamPicker } from '@/components/sections/team-tools';
import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { solutions } from '@/content/routes';
import { solutionPages } from '@/content/solutions';

export const metadata = seo(
  'Work management solutions by team',
  'See how software, marketing, product, operations, remote and agency teams use Workhuddle to keep ownership clear.',
  '/solutions',
);

export default function Page() {
  return (
    <Shell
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
      <Cta title="Start with the way your team works." />
    </Shell>
  );
}
