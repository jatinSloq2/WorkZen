import { Cta } from '@/components/sections/endmatter';
import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Finder } from '@/components/sections/interactive';
import { Section } from '@/components/sections/section';
import { features } from '@/content/routes';
import { featurePages } from '@/content/features';

export const metadata = seo(
  'Work management features',
  'Projects, tasks, workload, blockers and reports in one Workhuddle workspace.',
  '/features',
);

export default function Page() {
  return (
    <Shell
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
      <Cta title="See your team’s work in one place." />
    </Shell>
  );
}
