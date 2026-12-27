import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { Cta } from '@/components/sections/cta';
import { Stats } from '@/components/sections/extras';
import { FaqSearch } from '@/components/sections/library-tools';
import { questions } from '@/content/library';
import { moreQuestions } from '@/content/support';

export const metadata = seo(
  'FAQ',
  'Search answers about setup, projects, people, data and accounts.',
  '/faq',
);

export default function Page() {
  return (
    <Shell
      eyebrow="FAQ"
      title="Ask us anything."
      intro="Search answers about setup, projects, people, data and accounts."
    >
      <Stats />
      <Section eyebrow="ANSWERS" title="Find yours.">
        <FaqSearch items={[...questions, ...moreQuestions]} />
      </Section>
      <Cta title="One more question?" />
    </Shell>
  );
}
