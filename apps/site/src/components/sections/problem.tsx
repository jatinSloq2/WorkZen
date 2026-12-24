import { Section } from './section';

const problems = [
  ['Work is scattered', 'One place for projects and tasks', '-rotate-3'],
  ['Nobody knows the owner', 'A named owner on every task', 'rotate-2'],
  ['Deadlines slip quietly', 'Due dates and blockers in view', '-rotate-2'],
  ['Progress is guesswork', 'Progress built from finished tasks', 'rotate-3'],
] as const;

export function Problem() {
  return (
    <Section
      eyebrow="THE PROBLEM"
      title="Busy is easy. Knowing where things stand is not."
      intro="Point at or focus a card to see it straightened out."
    >
      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {problems.map(([bad, good, tilt]) => (
          <li key={bad} data-reveal>
            <div tabIndex={0} className="group h-44 [perspective:900px]">
              <div
                className={`relative h-full transition-transform duration-500 [transform-style:preserve-3d] group-hover:[transform:rotateY(180deg)] group-focus:[transform:rotateY(180deg)] ${tilt}`}
              >
                <p className="panel absolute inset-0 grid place-content-center text-center text-lg font-bold shadow-(--shadow-neo) [backface-visibility:hidden]">
                  {bad}
                </p>
                <p className="absolute inset-0 grid place-content-center rounded-(--radius-panel) bg-(--primary) p-4 text-center text-lg font-bold text-(--on-primary) [backface-visibility:hidden] [transform:rotateY(180deg)]">
                  {good}
                </p>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
