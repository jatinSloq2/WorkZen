'use client';

import { useEffect, useRef, useState } from 'react';
import { Shot } from '@/components/ui/shot';
import type { ShotId } from '@/content/shots';
import { Section } from './section';

const steps: [ShotId, string, string][] = [
  [
    'backlog',
    'Collect the work',
    'Put requests, bugs and ideas in the backlog. Give each one a priority, labels and a due date.',
  ],
  [
    'board',
    'Move it across the board',
    'Drag a card to its next stage, or use the keyboard. Filter by assignee, priority or label.',
  ],
  [
    'issue',
    'Keep the story on the task',
    'Subtasks, links and status history stay with the issue, so nobody has to ask what happened.',
  ],
  [
    'reports',
    'See how it went',
    'Reports show what is finished, what is open and where attention is needed.',
  ],
];

/** The screenshot stays put and changes as each step scrolls past. Small screens show one per step. */
export function Walkthrough() {
  const list = useRef<HTMLOListElement>(null);
  const [active, setActive] = useState(0);
  const [near, setNear] = useState(false);

  // Fetch every screenshot shortly before the section arrives, so each change can animate.
  useEffect(() => {
    if (!window.matchMedia('(min-width: 1024px)').matches) return;
    const watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          watch.disconnect();
        }
      },
      { rootMargin: '100% 0px' },
    );
    watch.observe(list.current!);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    const watch = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.step));
        }),
      { rootMargin: '-45% 0px -45% 0px' },
    );
    list.current!.querySelectorAll('[data-step]').forEach((el) => watch.observe(el));
    return () => watch.disconnect();
  }, []);

  return (
    <Section eyebrow="FROM BACKLOG TO DONE" title="One place for the whole journey.">
      <div className="lg:grid lg:grid-cols-[2fr_3fr] lg:gap-14">
        <ol ref={list}>
          {steps.map(([shot, title, text], i) => (
            <li
              key={shot}
              data-step={i}
              className="py-8 lg:flex lg:min-h-[65vh] lg:flex-col lg:justify-center"
            >
              <div
                className={`border-l-4 pl-5 transition-[border-color,opacity] duration-300 ${active === i ? 'border-(--primary)' : 'border-(--line) lg:opacity-40'}`}
              >
                <h3 className="display text-3xl">{title}</h3>
                <p className="mt-3 text-lg opacity-80">{text}</p>
              </div>
              <Shot id={shot} className="mt-6 lg:hidden" />
            </li>
          ))}
        </ol>
        <div className="hidden lg:block">
          <div aria-hidden className="sticky top-[22vh] aspect-[16/11]">
            {steps.map(([shot], i) => (
              <div
                key={shot}
                className="absolute inset-0 transition-[clip-path,transform,opacity] duration-700 motion-reduce:transition-none ease-(--ease-out)"
                style={{
                  clipPath: i <= active ? 'inset(0 0 0 0)' : 'inset(100% 0 0 0)',
                  opacity: i <= active ? 1 : 0,
                  transform: i < active ? 'scale(0.96)' : 'none',
                }}
              >
                <Shot id={shot} eager={near} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </Section>
  );
}
