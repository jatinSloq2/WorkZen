import { Reveal } from '@/components/animations/reveal';
import { HeroShell, type Chip } from '@/components/hero/hero-shell';
import type { View } from '@/components/hero/preview';
import { features, solutions } from '@/content/routes';

const views: Record<string, View> = {
  'project-management': 'Projects',
  'team-collaboration': 'Daily updates',
  'team-workload': 'Workload',
  accountability: 'Blockers',
  analytics: 'Reports',
};

const chips: Partial<Record<View, Chip[]>> & { Overview: Chip[] } = {
  Overview: [
    ['New task', 'Write release notes'],
    ['Moved', 'Launch email to review'],
    ['Owner', 'Ravi takes the invite link'],
    ['Done', 'Domain set up'],
  ],
  Projects: [
    ['Milestone', 'Designs approved'],
    ['Progress', 'Website launch'],
    ['Due soon', 'Public launch'],
    ['Template', 'Client onboarding'],
  ],
  'Daily updates': [
    ['Comment', 'Shorter headline?'],
    ['Mention', '@Asha check the copy'],
    ['File added', 'layout-v3.png'],
    ['Update', 'Layouts approved'],
  ],
  Workload: [
    ['Heavy week', 'Ravi has 7 open'],
    ['Has room', 'Meera has 2 open'],
    ['On leave', 'Kabir on Friday'],
    ['Reassigned', 'Two tasks to Meera'],
  ],
  Blockers: [
    ['Blocker raised', 'Server access'],
    ['Waiting on', 'Copy approval'],
    ['Cleared', 'Design question'],
    ['Due Friday', 'Release notes'],
  ],
  Reports: [
    ['Completed', '24 tasks'],
    ['Open', '11 tasks'],
    ['Blocked', '2 tasks'],
    ['Export', 'Ready to download'],
  ],
};

type Props = { id: string; title: string; intro: string; start?: View };

export function FeatureHero({ id, title, intro, start }: Props) {
  const view = start ?? views[id] ?? 'Overview';
  const words = title.split(' ');

  return (
    <Reveal>
      <HeroShell
        eyebrow={features[id] ?? solutions[id] ?? 'The Workzen platform'}
        lines={[words.slice(0, -2).join(' '), words.slice(-2).join(' ')]}
        intro={intro}
        action={{ label: 'See how it works', href: '#more' }}
        chips={chips[view] ?? chips.Overview}
        start={view}
      />
    </Reveal>
  );
}
