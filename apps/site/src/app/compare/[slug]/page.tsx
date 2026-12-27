import { notFound } from 'next/navigation';
import { Shell, Cards } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { compare } from '@/content/routes';

export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(compare).map((slug) => ({ slug }));

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  return { title: compare[(await params).slug as keyof typeof compare] };
}

const checks = [
  { title: 'Setup', text: 'How long until your team tracks real work?' },
  { title: 'Ownership', text: 'Can you see who owns each task at a glance?' },
  { title: 'Workflow', text: 'Do the stages match how you work?' },
  { title: 'Workload', text: 'Can you spot an overloaded teammate?' },
  { title: 'Reporting', text: 'Can you answer a status question without a meeting?' },
  { title: 'Cost', text: 'What is the total for your team size?' },
];

export default async function Page({ params }: Props) {
  const title = compare[(await params).slug as keyof typeof compare];
  if (!title) notFound();
  return (
    <Shell
      eyebrow="COMPARE"
      title={title}
      intro="We don’t publish claims about other products that we haven’t verified. Test both with one real project."
    >
      <Section eyebrow="CHECKLIST" title="What to compare.">
        <Cards items={checks} />
      </Section>
    </Shell>
  );
}
