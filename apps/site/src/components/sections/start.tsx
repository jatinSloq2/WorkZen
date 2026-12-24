import Link from 'next/link';
import { Section } from './section';

const roles = ['Owner', 'Admin', 'Manager', 'Team lead', 'Employee', 'Viewer'];
const safety = [
  ['Two-factor sign-in', 'Protect accounts with an authenticator code, with recovery codes as a backup.'],
  ['Activity log', 'See who changed what, and when.'],
  ['Data export', 'Take your workspace data with you.'],
];
const steps = [
  ['Create a workspace', 'Name it after your company or team.'],
  ['Invite your people', 'Send invitations and give each person a role.'],
  ['Add or import work', 'Start a project, or bring issues in from a CSV file, including a Jira export.'],
  ['Give it an owner', 'Assign the first tasks and set due dates.'],
];

export function Control() {
  return (
    <Section eyebrow="ACCESS AND SECURITY" title="The right people see the right work.">
      <ul className="grid gap-4 md:grid-cols-3">
        <li data-reveal className="panel p-8! md:col-span-3">
          <h3 className="display text-3xl">Six roles, from owner to viewer</h3>
          <ul className="mt-6 flex flex-wrap gap-3">
            {roles.map((r) => <li key={r} className="rounded-(--radius-control) border-2 border-(--foreground) px-4 py-2 font-bold first:border-(--primary) first:bg-(--primary) first:text-(--on-primary)">{r}</li>)}
          </ul>
        </li>
        {safety.map(([title, text]) => <li key={title} data-reveal className="panel p-6!"><h3 className="text-xl font-bold">{title}</h3><p className="mt-2 opacity-75">{text}</p></li>)}
      </ul>
    </Section>
  );
}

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
      <Link href="/signup" className="btn btn-primary mt-8">Create a workspace</Link>
    </Section>
  );
}
