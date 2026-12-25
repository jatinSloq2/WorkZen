import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { TemplateStudio } from '@/components/sections/studio';

export const metadata = seo(
  'Free task and project templates',
  'Free outlines from Workhuddle that you can copy into a task, project or message for your team.',
  '/templates',
);

export default function Page() {
  return (
    <Shell
      eyebrow="TEMPLATES"
      title="Start from a good outline."
      intro="Copy a template into a task, project or message."
    >
      <Section eyebrow="COPY AND USE" title="Pick one, fill it in, copy it.">
        <TemplateStudio />
      </Section>
    </Shell>
  );
}
