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
      lines={['Great teams don’t stay busy.', 'They make progress.']}
      intro="Plan projects, assign every task an owner and see what is stuck, all in one connected workspace."
      action={{ label: 'Explore the platform', href: '#platform' }}
      chips={chips}
    />
  );
}
