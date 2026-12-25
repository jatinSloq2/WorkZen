'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Preview, type View } from '@/components/hero/preview';
import { team } from '@/content/team';

const parts: { view: View; title: string; text: string; href: string }[] = [
  {
    view: 'Overview',
    title: 'Plan',
    text: 'Projects hold the tasks, owners and milestones for one goal.',
    href: '/features/project-management',
  },
  {
    view: 'Workload',
    title: 'Balance',
    text: 'See who has too much and who has room before agreeing a date.',
    href: '/features/team-workload',
  },
  {
    view: 'Blockers',
    title: 'Unblock',
    text: 'Stuck work is listed with what it is waiting for.',
    href: '/features/accountability',
  },
  {
    view: 'Reports',
    title: 'Review',
    text: 'Progress is read from the tasks, not collected by hand.',
    href: '/features/analytics',
  },
];

export function ProductTour() {
  const [at, setAt] = useState(0);
  const part = parts[at]!;
  return (
    <div>
      <div className="wrap grid gap-2 sm:grid-cols-4">
        {parts.map((p, i) => (
          <button
            key={p.title}
            type="button"
            aria-pressed={i === at}
            onClick={() => setAt(i)}
            className={`btn cursor-pointer ${i === at ? 'btn-primary' : ''}`}
          >
            {p.title}
          </button>
        ))}
      </div>
      <p className="wrap mt-6 text-center text-xl" aria-live="polite">
        {part.text}{' '}
        <Link href={part.href} className="font-bold underline">
          Learn more
        </Link>
      </p>
      <Preview key={part.view} start={part.view} autoplay={false} />
    </div>
  );
}

export function Roster() {
  const [open, setOpen] = useState(0);
  return (
    <ul className="border-b-2 border-(--line)">
      {team.map((person, i) => (
        <li key={person.role} className="border-t-2 border-(--line)">
          <button
            type="button"
            aria-expanded={i === open}
            onClick={() => setOpen(i)}
            className="grid w-full cursor-pointer grid-cols-[4rem_1fr_auto] items-center gap-5 py-6 text-left"
          >
            <span
              aria-hidden
              className={`display grid size-16 place-items-center rounded-full text-2xl transition-colors ${i === open ? 'bg-(--primary) text-(--on-primary)' : 'border-2 border-(--line)'}`}
            >
              {(person.name || person.role)[0]}
            </span>
            <span>
              <span className="display block text-2xl md:text-4xl">{person.role}</span>
              <span className="opacity-70">{person.name || 'Name to be added'}</span>
            </span>
            <span aria-hidden className="text-3xl text-(--primary-text)">
              {i === open ? '−' : '+'}
            </span>
          </button>
          {i === open && (
            <div className="rise pb-7 pl-21 text-lg leading-8">
              <p>
                <b>Looks after:</b> {person.owns}
              </p>
              {person.bio && <p className="mt-2 opacity-80">{person.bio}</p>}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
