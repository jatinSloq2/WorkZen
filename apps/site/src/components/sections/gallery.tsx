import { Shot } from '@/components/ui/shot';
import type { ShotId } from '@/content/shots';

const screens: [ShotId, string][] = [
  ['my-issues', 'Your own list of what is assigned to you.'],
  ['workload', 'Who is carrying how much.'],
  ['daily-updates', 'Progress and next steps, written once.'],
  ['timesheet', 'Time logged against the work.'],
  ['inbox', 'Changes that concern you.'],
  ['search', 'Find an issue or project quickly.'],
];

export function Gallery() {
  return (
    <section id="screens" data-gallery className="wrap scroll-mt-24 pt-0 mt-(--space-section)">
      <div data-pin>
        <p className="mb-3 font-mono text-sm font-semibold text-(--accent)">SCREENS</p>
        <h2 className="display mb-6 text-(length:--text-title) leading-tight">
          Look around the workspace.
        </h2>
        <ul data-track className="gallery-track" tabIndex={0} aria-label="Product screens">
          {screens.map(([id, text]) => (
            <li key={id}>
              <Shot id={id} />
              <p className="mt-3 text-lg">{text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
