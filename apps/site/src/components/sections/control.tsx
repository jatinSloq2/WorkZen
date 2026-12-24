'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Section } from './section';

const roles = ['Owner', 'Admin', 'Manager', 'Team lead', 'Employee', 'Viewer'];
const summaries = [
  'Full control of the workspace.',
  'Manages members, settings and workflows.',
  'Creates projects and runs the work in them.',
  'Leads a team and assigns its work.',
  'Creates issues and does the work.',
  'Read-only access to shared reports.',
];
// One entry per role, in the order above. Mirrors packages/shared/src/permissions.ts: update both together.
const abilities: [string, (string | null)[]][] = [
  ['Invite members and change roles', ['Yes', 'Yes', null, null, null, null]],
  ['Create projects', ['Yes', 'Yes', 'Yes', null, null, null]],
  ['Create and edit issues', ['Yes', 'Yes', 'Yes', 'Yes', 'Yes', null]],
  [
    'Assign work',
    ['Anyone', 'Anyone', 'In their projects', 'In their team', 'To themselves', null],
  ],
  ['See workload', ['Everyone', 'Everyone', 'Their projects', 'Their team', 'Their own', null]],
  ['View reports', ['All', 'All', 'Their projects', 'Their team', 'Their own', 'Shared only']],
  ['Read the activity log', ['Yes', 'Yes', null, null, null, null]],
  ['Export workspace data', ['Yes', null, null, null, null, null]],
];

const delay = (i: number) => ({ animationDelay: `${i * 90}ms` }) as CSSProperties;

const demos: [string, string, ReactNode][] = [
  [
    'Two-factor sign-in',
    'Protect accounts with an authenticator code, with recovery codes as a backup.',
    <div key="2fa" className="flex gap-2">
      {[4, 8, 1, 5, 2, 9].map((n, i) => (
        <span
          key={i}
          style={delay(i * 2)}
          className="rise grid h-11 flex-1 place-items-center rounded border-2 border-(--primary) font-mono text-lg font-bold"
        >
          {n}
        </span>
      ))}
    </div>,
  ],
  [
    'Activity log',
    'Owners and admins see who changed what, and when.',
    <ul key="log" className="space-y-2">
      {['Asha invited Kabir', 'Ravi changed a due date', 'Meera moved a task to Done'].map(
        (line, i) => (
          <li key={line} style={delay(i * 3)} className="rise rounded border border-(--line) p-2">
            {line}
          </li>
        ),
      )}
    </ul>,
  ],
  [
    'Data export',
    'The owner can take the workspace data with them.',
    <div key="export">
      <div className="h-3 overflow-hidden rounded bg-(--line)">
        <span className="fill block h-full bg-(--primary)" />
      </div>
      <p className="rise mt-3 font-semibold [animation-delay:1.6s]">Export ready to download</p>
    </div>,
  ],
];

export function Control() {
  const [role, setRole] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const visible = useRef(false);

  // Roles take turns until the visitor picks one.
  useEffect(() => {
    setPlaying(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const watch = new IntersectionObserver(
      ([entry]) => {
        visible.current = entry!.isIntersecting;
      },
      { threshold: 0.4 },
    );
    watch.observe(card.current!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      if (visible.current) setRole((r) => (r + 1) % roles.length);
    }, 3000);
    return () => clearInterval(timer);
  }, [playing]);

  return (
    <Section
      eyebrow="ACCESS AND SECURITY"
      title="The right people see the right work."
      intro="Tap a role to see what it can do."
    >
      <div ref={card} className="panel border-2! p-5! shadow-(--shadow-neo) md:p-8!">
        <div className="flex flex-wrap items-center gap-3">
          {roles.map((name, i) => (
            <button
              key={name}
              type="button"
              aria-pressed={role === i}
              onClick={() => {
                setPlaying(false);
                setRole(i);
              }}
              className={`btn ${role === i ? 'btn-primary' : ''}`}
            >
              {name}
            </button>
          ))}
          <button
            type="button"
            className="ml-auto min-h-11 cursor-pointer text-sm underline"
            onClick={() => setPlaying(!playing)}
          >
            {playing ? 'Pause' : 'Play'}
          </button>
        </div>
        <div aria-live={playing ? 'off' : 'polite'}>
          <p key={role} className="rise display mt-6 text-2xl">
            {summaries[role]}
          </p>
          <ul key={`list-${role}`} className="mt-5 grid gap-2 md:grid-cols-2">
            {abilities.map(([name, values], i) => {
              const value = values[role];
              return (
                <li
                  key={name}
                  style={delay(i)}
                  className={`rise flex items-center gap-3 rounded-lg border p-3 ${value ? 'border-(--primary)' : 'border-(--line)'}`}
                >
                  <span
                    aria-hidden
                    className={`grid size-6 shrink-0 place-items-center rounded font-black ${value ? 'bg-(--primary) text-(--on-primary)' : 'bg-(--line)'}`}
                  >
                    {value ? '✓' : '–'}
                  </span>
                  <span className={`flex-1 ${value ? 'font-semibold' : 'opacity-60'}`}>{name}</span>
                  <span className="text-right text-sm opacity-70">
                    {value === 'Yes' ? <span className="sr-only">Yes</span> : (value ?? 'No')}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <ul className="mt-4 grid items-start gap-4 md:grid-cols-3">
        {demos.map(([title, text, demo], i) => (
          <li key={title} data-reveal>
            <div className={`panel transition-colors ${open === i ? 'border-(--primary)!' : ''}`}>
              <button
                type="button"
                aria-expanded={open === i}
                onClick={() => setOpen(open === i ? null : i)}
                className="block w-full cursor-pointer p-2 text-left"
              >
                <span className="flex justify-between gap-3 text-xl font-bold">
                  {title}
                  <span
                    aria-hidden
                    className={`text-(--primary-text) transition-transform ${open === i ? 'rotate-45' : ''}`}
                  >
                    +
                  </span>
                </span>
                <span className="mt-2 block opacity-75">{text}</span>
              </button>
              {open === i && (
                <div className="p-2 pt-4 text-sm">
                  <p className="mb-2 text-xs opacity-60">Example</p>
                  {demo}
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
