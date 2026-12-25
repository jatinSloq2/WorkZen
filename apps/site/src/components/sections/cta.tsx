'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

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
    'Try Workhuddle',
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
    'Use it in Workhuddle',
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

const steps = ['Create a workspace', 'Invite your team', 'Assign the first task'];
const heading = 'display text-[clamp(2.2rem,5vw,4.5rem)] leading-none text-balance';

/** One of four closing designs, picked again on each visit and each page. */
export function Cta({ title }: { title: string }) {
  const [text] = useCopy();
  const path = usePathname();
  const [variant, setVariant] = useState(0);
  useEffect(() => setVariant(Math.floor(Math.random() * 4)), [path]);

  const body = [
    <div key="band" className="cta">
      <i aria-hidden />
      <i aria-hidden />
      <h2 className={`relative mx-auto max-w-3xl ${heading}`}>{title}</h2>
      <p className="relative mx-auto mt-5 max-w-xl text-lg">{text}</p>
      <Actions />
    </div>,
    <div
      key="split"
      className="panel grid items-center gap-8 p-8! shadow-(--shadow-neo) md:grid-cols-[3fr_2fr] md:p-14!"
    >
      <h2 className={heading}>{title}</h2>
      <div className="text-center">
        <p className="text-lg opacity-80">{text}</p>
        <Actions />
      </div>
    </div>,
    <div key="steps" className="border-y-2 border-(--line) py-14 text-center">
      <h2 className={`mx-auto max-w-3xl ${heading}`}>{title}</h2>
      <ol className="mt-10 grid gap-4 md:grid-cols-3">
        {steps.map((step, i) => (
          <li key={step} className="panel lift p-6!">
            <span className="display block text-4xl text-(--primary-text)">{i + 1}</span>
            {step}
          </li>
        ))}
      </ol>
      <Actions />
    </div>,
    <div key="orbit" className="cta-orbit">
      <i aria-hidden />
      <h2 className={`relative mx-auto max-w-3xl ${heading}`}>{title}</h2>
      <p className="relative mx-auto mt-5 max-w-xl text-lg opacity-80">{text}</p>
      <Actions />
    </div>,
  ];

  return (
    <section className="wrap pt-(--space-section)">
      <div className="rise">{body[variant]}</div>
    </section>
  );
}
