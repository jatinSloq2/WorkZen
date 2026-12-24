import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { Cta } from '@/components/sections/endmatter';
import { Finder } from '@/components/sections/interactive';
import { posts } from '@/content/library';

export const metadata = seo(
  'Blog on task and team management',
  'Short reads from Workzen on task ownership, planning, weekly reviews, workload and teamwork.',
  '/blog',
);

export default function Page() {
  return (
    <Shell
      eyebrow="BLOG"
      title="Notes on working well."
      intro="Short reads on ownership, planning and teamwork."
    >
      <Section eyebrow="ARTICLES" title="Latest reading.">
        <Finder
          noun="articles"
          items={Object.entries(posts).map(([slug, p]) => ({
            title: p.title,
            text: p.intro,
            href: `/blog/${slug}`,
          }))}
        />
      </Section>
      <Cta title="Put it into practice." />
    </Shell>
  );
}
