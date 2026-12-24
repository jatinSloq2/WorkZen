import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { Cta } from '@/components/sections/endmatter';
import { FaqSearch } from '@/components/sections/library-tools';
import { questions } from '@/content/library';

export const metadata = seo('FAQ', 'Search answers about the product, data and accounts.', '/faq');

export default function Page() {
  return (
    <Shell
      eyebrow="FAQ"
      title="Ask us anything."
      intro="Search answers about the product, data and accounts."
    >
      <Section eyebrow="ANSWERS" title="Find yours.">
        <FaqSearch items={questions} />
      </Section>
      <Cta title="Put it into practice." />
    </Shell>
  );
}
