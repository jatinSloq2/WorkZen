import { FeatureHero } from '@/components/sections/feature-hero';
import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Finder } from '@/components/sections/interactive';
import { Section } from '@/components/sections/section';
import { features } from '@/content/routes';
import { featurePages } from '@/content/features';

export const metadata = seo(
  'Features',
  'Projects, tasks, workload, blockers and reports in one Workzen workspace.',
  '/features',
);

export default function Page() {
  return (
    <Shell
      hero={
        <FeatureHero
          id="all"
          title="Everything that moves work forward."
          intro="Plan projects, give work an owner, spot blockers and read progress in one workspace."
        />
      }
      eyebrow="FEATURES"
      title="Everything that moves work forward."
      intro="Pick a page to see the problem it addresses and where it helps."
    >
      <Section eyebrow="ALL" title="Explore.">
        <div id="more" className="scroll-mt-24">
          <Finder
            items={Object.entries(features).map(([slug, title]) => ({
              title,
              text: featurePages[slug as keyof typeof features]!.headline,
              href: `/features/${slug}`,
            }))}
          />
        </div>
      </Section>
    </Shell>
  );
}
