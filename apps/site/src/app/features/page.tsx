import { Shell, Cards } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { features } from '@/content/routes';
import { featurePages } from '@/content/features';

export const metadata = { title: 'Features' };

export default function Page() {
  return (
    <Shell eyebrow="FEATURES" title="Everything that moves work forward." intro="Pick a page to see the problem it addresses and where it helps.">
      <Section eyebrow="ALL" title="Explore.">
        <Cards items={Object.entries(features).map(([slug, title]) => ({ title, text: featurePages[slug as keyof typeof features]!.headline, href: `/features/${slug}` }))} />
      </Section>
    </Shell>
  );
}
