import { seo } from '@/lib/seo/meta';
import { Shell, Cards } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { solutions } from '@/content/routes';
import { solutionPages } from '@/content/solutions';

export const metadata = seo('Solutions', 'How different teams use Workzen to keep ownership clear.', '/solutions');

export default function Page() {
  return (
    <Shell eyebrow="SOLUTIONS" title="Built around how your team works." intro="Pick a page to see the problem it addresses and where it helps.">
      <Section eyebrow="ALL" title="Explore.">
        <Cards items={Object.entries(solutions).map(([slug, title]) => ({ title, text: solutionPages[slug as keyof typeof solutions]!.headline, href: `/solutions/${slug}` }))} />
      </Section>
    </Shell>
  );
}
