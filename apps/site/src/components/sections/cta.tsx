'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const copy: Record<string, string[]> = {
  about: [
    'See what we are building and tell us what your team needs.',
    'Talk to us',
    '/contact',
    'Read the roadmap',
    '/roadmap',
  ],
  contact: [
    'Prefer to look around first? Start with a workspace.',
    'Create a workspace',
    '/signup',
    'Browse help',
    '/help',
  ],
  faq: [
    'Still unsure? Send the question to a person.',
    'Ask a question',
    '/contact',
    'Open help center',
    '/help',
  ],
  help: [
    'Could not solve it? Tell us what happened.',
    'Contact support',
    '/contact?topic=Support',
    'Read the FAQ',
    '/faq',
  ],
  resources: [
    'Copy an outline and use it in your next planning session.',
    'Get templates',
    '/templates',
    'Read guides',
    '/guides',
  ],
  features: [
    'Try it with one real project and your own team.',
    'Start a project',
    '/signup',
    'Compare tools',
    '/compare',
  ],
  solutions: [
    'Set up a workspace shaped around how your team works.',
    'Build your workspace',
    '/signup',
    'See features',
    '/features',
  ],
  pricing: [
    'Questions about plans or team size?',
    'Ask about plans',
    '/contact?topic=Sales',
    'Read the FAQ',
    '/faq',
  ],
  compare: [
    'The fairest comparison is a week of your own work.',
    'Try Workzen',
    '/signup',
    'See features',
    '/features',
  ],
  blog: [
    'Turn an idea you read into a habit.',
    'See playbooks',
    '/resources',
    'Get templates',
    '/templates',
  ],
  templates: [
    'Put an outline to work with your team.',
    'Use it in Workzen',
    '/signup',
    'Read guides',
    '/guides',
  ],
  '': [
    'Create a workspace, invite your team and give the first task an owner.',
    'Get started',
    '/signup',
    'Contact us',
    '/contact',
  ],
};

function useCopy() {
  return copy[usePathname().split('/')[1] ?? ''] ?? copy['']!;
}

export function Actions() {
  const [, first, to, second, other] = useCopy();
  return (
    <div className="relative mt-8 flex flex-wrap justify-center gap-4">
      <Link href={to!} className="btn btn-primary">
        {first}
      </Link>
      <Link href={other!} className="btn">
        {second}
      </Link>
    </div>
  );
}

export function Cta({ title }: { title: string }) {
  const [text] = useCopy();
  return (
    <section className="wrap py-(--space-section)">
      <div data-reveal className="cta">
        <i aria-hidden />
        <i aria-hidden />
        <h2 className="display relative mx-auto max-w-3xl text-[clamp(2.2rem,5vw,4.5rem)] leading-none text-balance">
          {title}
        </h2>
        <p className="relative mx-auto mt-5 max-w-xl text-lg">{text}</p>
        <Actions />
      </div>
    </section>
  );
}
