import { seo } from '@/lib/seo/meta';
import { Shell } from '@/components/sections/page-kit';
import { Section } from '@/components/sections/section';
import { Stats } from '@/components/sections/extras';
import { TopicBrowser } from '@/components/sections/studio';
import { questions } from '@/content/library';
import { moreQuestions } from '@/content/support';

export const metadata = seo(
  'FAQ',
  'Search answers about setup, projects, people, data and accounts.',
  '/faq',
);

const topics: [string, RegExp][] = [
  ['Accounts and data', /data|export|import|password|account|two-factor|delete|private|role/i],
  ['Teams and people', /team|people|person|invite|workload|leave/i],
  ['Projects and tasks', /project|task|work|milestone|blocker|issue/i],
];
const topic = (q: string) => topics.find(([, match]) => match.test(q))?.[0] ?? 'General';

export default function Page() {
  return (
    <Shell
      eyebrow="FAQ"
      title="Ask us anything."
      intro="Search answers about setup, projects, people, data and accounts."
    >
      <Stats />
      <Section eyebrow="ANSWERS" title="Find yours.">
        <TopicBrowser items={[...questions, ...moreQuestions].map(([q, a]) => [topic(q), q, a])} />
      </Section>
    </Shell>
  );
}
