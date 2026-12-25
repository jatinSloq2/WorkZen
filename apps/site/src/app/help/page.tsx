import { seo } from '@/lib/seo/meta';
import { Cards, Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { Cta } from '@/components/sections/cta';
import { TopicBrowser } from '@/components/sections/studio';
import { glossary } from '@/content/support';

export const metadata = seo(
  'Help center',
  'Set up your workspace, run projects and fix common problems.',
  '/help',
);

export default function Page() {
  return (
    <Shell
      eyebrow="HELP CENTER"
      title="How can we help?"
      intro="Set up your workspace, run projects and fix common problems."
    >
      <Section eyebrow="TOPICS" title="Search or browse.">
        <TopicBrowser />
      </Section>
      <Section eyebrow="GLOSSARY" title="Words we use.">
        <Cards items={glossary.map(([title, text]) => ({ title, text }))} />
      </Section>
      <Cta title="We are here for the hard ones." />
    </Shell>
  );
}
