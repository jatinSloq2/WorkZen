import type { CSSProperties } from 'react';
import { Shot } from '@/components/ui/shot';
import type { ShotId } from '@/content/shots';
import { Section } from './section';

const tour: [string, string, string, [string, string][], ShotId][] = [
  [
    'Blockers',
    'Stuck work speaks up.',
    'Record what is holding a task and who can clear it.',
    [
      ['Invite email link', 'Waiting on Ravi'],
      ['Schedule posts', 'Needs approval'],
    ],
    'blockers',
  ],
  [
    'Daily updates',
    'Stand-up without the meeting.',
    'Each person notes progress and next steps in one place.',
    [
      ['Asha', 'Release notes drafted'],
      ['Meera', 'Layouts approved'],
    ],
    'daily-updates',
  ],
  [
    'Time off and holidays',
    'Plan around who is away.',
    'Keep leave and holidays beside the work, so dates stay realistic.',
    [
      ['Kabir', 'On leave Friday'],
      ['25 December', 'Holiday'],
    ],
    'time-off',
  ],
  [
    'Reports',
    'Answers before the status meeting.',
    'See what is finished, what is open and where attention is needed.',
    [
      ['Website launch', '50% done'],
      ['Mobile app', '25% done'],
    ],
    'reports',
  ],
];
const day = [
  ['09:00', 'Check My issues', 'Everyone starts with their own list.'],
  ['11:00', 'Raise a blocker', 'The problem is visible while there is time to fix it.'],
  ['14:00', 'Rebalance work', 'A lead moves a task from a full plate to a lighter one.'],
  ['17:00', 'Post an update', 'Tomorrow starts with context.'],
];
const roles = [
  ['Team members', 'Know what is yours, what is due and what comes next.'],
  ['Team leads', 'See blockers and workload early enough to act.'],
  ['Managers', 'Follow project progress without chasing people for it.'],
];
const rows = [
  ['Task owner', 'Somewhere in a chat', 'Named on the task'],
  ['Progress', 'Asked for in meetings', 'Read from finished tasks'],
  ['Blockers', 'Found after the deadline', 'Listed while open'],
  ['Leave', 'In a separate calendar', 'Beside the plan'],
];
const included = [
  'Projects',
  'Issues',
  'Teams',
  'People',
  'Custom fields',
  'Project templates',
  'Recurring work',
  'CSV import',
  'Data export',
  'Search',
  'Notifications',
  'Invitations',
  'Timesheet',
  'Activity log',
  'Workload',
  'Reports',
];

export function Tour() {
  return (
    <Section eyebrow="INSIDE THE WORKSPACE" title="More than a task list.">
      <div className="space-y-6">
        {tour.map(([tag, title, text, items, shot], i) => (
          <article key={tag} data-stack className="stack" style={{ '--i': i } as CSSProperties}>
            <div className="panel grid items-center gap-8 p-6! md:grid-cols-[2fr_3fr] md:p-10!">
              <div>
                <p className="font-mono text-sm text-(--accent)">{tag}</p>
                <h3 className="display mt-3 text-4xl">{title}</h3>
                <p className="mt-3 text-lg opacity-80">{text}</p>
                <ul className="mt-6 space-y-2">
                  {items.map(([a, b]) => (
                    <li
                      key={a}
                      className="flex flex-wrap justify-between gap-2 rounded-lg border border-(--line) bg-(--background) p-3"
                    >
                      <b>{a}</b>
                      <span className="opacity-70">{b}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Shot id={shot} />
            </div>
          </article>
        ))}
      </div>
    </Section>
  );
}

export function Day() {
  return (
    <>
      <Section eyebrow="A WORKING DAY" title="From first check-in to hand-off.">
        <div aria-hidden data-draw className="mb-4 h-1.5 rounded bg-(--primary)" />
        <ol className="grid gap-px overflow-hidden rounded-(--radius-panel) bg-(--line) md:grid-cols-4">
          {day.map(([time, title, text]) => (
            <li key={time} data-reveal className="bg-(--surface) p-6">
              <span className="display text-4xl text-(--primary-text)">{time}</span>
              <h3 className="mt-8 text-lg font-bold">{title}</h3>
              <p className="mt-2 opacity-75">{text}</p>
            </li>
          ))}
        </ol>
      </Section>
      <Section eyebrow="FOR EVERY ROLE" title="One workspace, three points of view.">
        <ul className="grid gap-4 md:grid-cols-3">
          {roles.map(([who, text], i) => (
            <li key={who} data-reveal className="panel p-8!">
              <i
                aria-hidden
                className={`block size-14 bg-(--accent) ${['rounded-full', 'rounded-tl-full', 'rotate-45 scale-75'][i]}`}
              />
              <h3 className="display mt-8 text-3xl">{who}</h3>
              <p className="mt-2 opacity-80">{text}</p>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

export function Connected() {
  return (
    <>
      <Section eyebrow="THE DIFFERENCE" title="Scattered work, or connected work.">
        <div data-reveal className="panel p-1! sm:p-4!">
          <table className="w-full text-left text-sm sm:text-base">
            <thead>
              <tr>
                <th className="p-2 sm:p-4">
                  <span className="sr-only">Topic</span>
                </th>
                <th className="p-2 sm:p-4">Scattered tools</th>
                <th className="p-2 sm:p-4 text-(--primary-text)">With Workhuddle</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([a, b, c]) => (
                <tr key={a} className="border-t border-(--line)">
                  <th className="p-2 sm:p-4">{a}</th>
                  <td className="p-2 sm:p-4 opacity-60">{b}</td>
                  <td className="p-2 sm:p-4 font-semibold">{c}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section eyebrow="INCLUDED" title="The details teams ask for.">
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {included.map((x) => (
            <li key={x} data-reveal className="panel display text-xl">
              {x}
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
