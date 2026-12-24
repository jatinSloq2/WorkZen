import Link from 'next/link';
import { Section } from './section';

const steps = [
  ['Create a workspace', 'Name it after your company or team.'],
  ['Invite your people', 'Send invitations and give each person a role.'],
  [
    'Add or import work',
    'Start a project, or bring issues in from a CSV file, including a Jira export.',
  ],
  ['Give it an owner', 'Assign the first tasks and set due dates.'],
];

export function Start() {
  return (
    <Section eyebrow="GETTING STARTED" title="Four steps to a working board.">
      <div aria-hidden data-draw className="mb-4 h-1.5 rounded bg-(--accent)" />
      <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map(([title, text], i) => (
          <li key={title} data-reveal className="panel p-6!">
            <span className="display text-5xl text-(--primary-text)">{i + 1}</span>
            <h3 className="mt-6 text-lg font-bold">{title}</h3>
            <p className="mt-2 opacity-75">{text}</p>
          </li>
        ))}
      </ol>
      <Link href="/signup" className="btn btn-primary mt-8">
        Create a workspace
      </Link>
    </Section>
  );
}
