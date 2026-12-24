import Link from 'next/link';
import { Reveal } from '@/components/animations/reveal';
import { Title } from '@/components/hero/motion';
import { Deco, FloatingChips } from '@/components/hero/random';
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
        <Deco />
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
          <FloatingChips items={chips} />
          <div data-hero-stage>
            <Preview start={views[id]} />
          </div>
        </div>
      </header>
    </Reveal>
  );
}
