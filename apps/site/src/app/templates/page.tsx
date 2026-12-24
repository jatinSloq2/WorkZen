import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { Cta } from '@/components/sections/endmatter';
import { CopyCards } from '@/components/sections/library-tools';
import { templates } from '@/content/library';

export const metadata = seo(
  'Free task and project templates',
  'Free outlines from Workzen that you can copy into a task, project or message for your team.',
  '/templates',
);

export default function Page() {
  return (
    <Shell
      eyebrow="TEMPLATES"
      title="Start from a good outline."
      intro="Copy a template into a task, project or message."
    >
      <Section eyebrow="COPY AND USE" title="Six everyday templates.">
        <CopyCards items={templates} />
      </Section>
      <Cta title="Put it into practice." />
    </Shell>
  );
}
