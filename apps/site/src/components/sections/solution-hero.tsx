import Link from 'next/link';
import { Reveal } from '@/components/animations/reveal';
import { Title } from '@/components/hero/motion';
import { Deco, FloatingChips } from '@/components/hero/random';
import { Preview, type View } from '@/components/hero/preview';

type Props = { name: string; title: string; intro: string; steps: string[]; start: View };

/** Centred headline, the team’s four steps as tilted cards, then the preview. */
export function SolutionHero({ name, title, intro, steps, start }: Props) {
  return (
    <Reveal>
      <header className="hero">
        <Deco />
        <div className="wrap relative text-center">
          <p className="rise font-mono text-sm text-(--accent)">{name}</p>
          <h1 className="display mx-auto mt-4 max-w-5xl text-[clamp(2.6rem,5.4vw,5.25rem)] leading-[0.98]">
            <Title text={title} />
          </h1>
          <p className="rise mx-auto mt-6 max-w-2xl text-lg leading-8 opacity-80 [animation-delay:450ms]">
            {intro}
          </p>
          <div className="rise mt-8 flex flex-wrap justify-center gap-4 [animation-delay:600ms]">
            <Link href="/signup" className="btn btn-primary">
              Get started
            </Link>
            <a href="#more" className="btn">
              See how it works
            </a>
          </div>
          <ol className="mt-14 grid gap-5 text-left sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((step, i) => (
              <li key={step} className="rise" style={{ animationDelay: `${0.7 + i * 0.18}s` }}>
                <div className="panel lift h-full border-2! lg:odd:-rotate-2">
                  <span className="display mb-2 block text-3xl text-(--primary-text)">{i + 1}</span>
                  <b>{step}</b>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <div className="stage-in">
          <FloatingChips items={steps} />
          <div data-hero-stage>
            <Preview start={start} />
          </div>
        </div>
      </header>
    </Reveal>
  );
}
