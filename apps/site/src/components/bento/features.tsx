'use client';

import Link from 'next/link';
import type { PointerEvent } from 'react';
import { features } from '@/content/routes';
import { Section } from '@/components/sections/section';

type Visual = 'bars' | 'list' | 'nodes' | 'people';
const cards: [keyof typeof features, string, Visual, string][] = [
  [
    'project-management',
    'Projects, milestones and progress in one workspace.',
    'bars',
    'sm:col-span-2 lg:row-span-2',
  ],
  ['task-management', 'Create, assign, prioritize and track work.', 'list', ''],
  ['team-collaboration', 'Keep conversations next to the work.', 'people', ''],
  ['workflow-management', 'Stages that match how your team works.', 'nodes', ''],
  ['team-workload', 'See how tasks are spread across people.', 'bars', ''],
  ['accountability', 'Keep ownership, deadlines and blockers visible.', 'list', 'sm:col-span-2'],
  ['analytics', 'Understand delivery trends and project health.', 'bars', ''],
  ['issue-tracking', 'Track bugs and requests to the finish.', 'nodes', ''],
];

function Art({ kind }: { kind: Visual }) {
  if (kind === 'bars')
    return (
      <div aria-hidden className="flex h-full min-h-20 items-end gap-2">
        {[45, 70, 55, 90, 65, 100].map((h, i) => (
          <span
            key={i}
            className="bar flex-1 rounded-t bg-(--primary)"
            style={{ height: `${h}%`, animationDelay: `${i * 0.2}s` }}
          />
        ))}
      </div>
    );
  if (kind === 'list')
    return (
      <div aria-hidden className="space-y-2">
        {[80, 60, 70].map((w, i) => (
          <span key={w} className="flex items-center gap-2">
            <i
              className={`size-4 rounded border-2 border-(--primary) ${i ? '' : 'bg-(--primary)'}`}
            />
            <i className="h-2 rounded bg-(--line)" style={{ width: `${w}%` }} />
          </span>
        ))}
      </div>
    );
  return (
    <div aria-hidden className="flex items-center">
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="flex flex-1 items-center last:flex-none">
          <i
            className={`bob size-8 border-2 border-(--accent) bg-(--surface) ${kind === 'people' ? 'rounded-full' : 'rounded-md'}`}
            style={{ animationDelay: `${i * 0.35}s` }}
          />
          {i < 3 && <i className="h-0.5 flex-1 bg-(--line)" />}
        </span>
      ))}
    </div>
  );
}

const tilt = (e: PointerEvent<HTMLAnchorElement>) => {
  if (e.pointerType !== 'mouse') return;
  const el = e.currentTarget,
    r = el.getBoundingClientRect();
  el.style.transform = `perspective(900px) rotateX(${(0.5 - (e.clientY - r.top) / r.height) * 8}deg) rotateY(${((e.clientX - r.left) / r.width - 0.5) * 8}deg)`;
};

export function Features() {
  return (
    <Section id="features" eyebrow="FEATURES" title="Everything a team needs to move work forward.">
      <ul className="grid auto-rows-[minmax(14rem,auto)] gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map(([slug, text, art, span]) => (
          <li key={slug} data-reveal className={span}>
            <Link
              href={`/features/${slug}`}
              onPointerMove={tilt}
              onPointerLeave={(e) => (e.currentTarget.style.transform = '')}
              className="panel flex h-full flex-col gap-3 transition-[transform,box-shadow] hover:shadow-(--shadow-neo)"
            >
              <h3 className="text-xl font-bold">{features[slug]}</h3>
              <p className="opacity-75">{text}</p>
              <div className="mt-auto flex-1 content-end pt-3">
                <Art kind={art} />
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}
