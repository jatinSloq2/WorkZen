import { HeroShell, type Chip } from './hero-shell';

const chips: Chip[] = [
  ['Blocker raised', 'Invite email link'],
  ['Task done', 'Page layouts approved'],
  ['New owner', 'Ravi has offline list'],
  ['Due Friday', 'Launch email'],
];

export function Hero() {
  return (
    <HeroShell
      eyebrow="The workspace for teams that deliver"
      lines={['Everything your team needs', 'to move forward.']}
      intro="Projects. People. Progress. All in one workspace. Give every task an owner and see what is stuck."
      action={{ label: 'Explore the platform', href: '#platform' }}
      chips={chips}
    />
  );
}
