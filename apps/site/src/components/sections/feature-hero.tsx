import Link from 'next/link';
import { Reveal } from '@/components/animations/reveal';
import { Deco, Title } from '@/components/hero/motion';
import { Preview, type View } from '@/components/hero/preview';

const views: Record<string, View> = {
  'project-management': 'Projects',
  'team-collaboration': 'Daily updates',
  'team-workload': 'Workload',
  accountability: 'Blockers',
  analytics: 'Reports',
};

type Props = { id: string; title: string; intro: string; chips: string[] };

/** Split headline, two chips pinned to a playing preview. */
export function FeatureHero({ id, title, intro, chips }: Props) {
  return (
    <Reveal>
      <header className="hero">
        <Deco kind="feature" />
        <div className="wrap relative grid items-end gap-8 lg:grid-cols-[3fr_2fr]">
          <h1 className="display text-[clamp(2.6rem,5.4vw,5.25rem)] leading-[0.98]">
            <Title text={title} />
          </h1>
          <div className="rise [animation-delay:450ms]">
            <p className="text-lg leading-8 opacity-80">{intro}</p>
            <div className="mt-6 flex flex-wrap gap-4">
              <Link href="/signup" className="btn btn-primary">
                Get started
              </Link>
              <a href="#more" className="btn">
                See how it works
              </a>
            </div>
          </div>
        </div>
        <div className="stage-in">
          {chips.slice(0, 2).map((chip, i) => (
            <p
              key={chip}
              aria-hidden
              className={`chip hidden lg:block ${i ? 'right-[3%] bottom-10' : 'top-8 left-[2%]'}`}
              style={{ animationDelay: `${1 + i * 0.3}s, ${-i * 1.5}s` }}
            >
              <b>{chip}</b>
            </p>
          ))}
          <div data-hero-stage>
            <Preview start={views[id]} />
          </div>
        </div>
      </header>
    </Reveal>
  );
}
