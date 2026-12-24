import { Preview, type View } from './preview';

export type Chip = [tag: string, text: string];

const places = [
  'left-[3%] top-[17rem]',
  'right-[3%] top-[19rem]',
  'left-[7%] top-[24rem]',
  'right-[8%] top-[26rem]',
];

/** Headline words rise one after another. */
function Words({ text, from }: { text: string; from: number }) {
  return text.split(' ').map((word, i) => (
    <span key={word + i}>
      <span className="word">
        <span style={{ animationDelay: `${(from + i) * 70}ms` }}>{word}</span>
      </span>{' '}
    </span>
  ));
}

type Props = {
  eyebrow: string;
  lines: [string, string];
  intro: string;
  action: { label: string; href: string };
  chips: Chip[];
  start?: View;
};

/** The animated hero shared by the home, feature and solution pages. */
export function HeroShell({ eyebrow, lines: [first, second], intro, action, chips, start }: Props) {
  return (
    <header className="hero">
      <div aria-hidden className="hero-geo">
        <b data-parallax="140">
          <i />
        </b>
        <b data-parallax="-160">
          <i />
        </b>
        <b data-parallax="220">
          <i />
        </b>
      </div>
      <div aria-hidden className="hidden min-[1360px]:block">
        {chips.map(([tag, text], i) => (
          <p
            key={tag}
            className={`chip ${places[i]}`}
            style={{ animationDelay: `${0.9 + i * 0.2}s, ${-i * 1.3}s` }}
          >
            <span className="block text-xs text-(--accent)">{tag}</span>
            <b>{text}</b>
          </p>
        ))}
      </div>
      <div className="relative mx-auto max-w-[84rem] px-5 text-center">
        <p className="rise font-mono text-sm text-(--accent)">{eyebrow}</p>
        <h1 className="display mt-5 text-[clamp(2.6rem,5.8vw,5.75rem)] leading-[0.95]">
          <Words text={first} from={1} />
          <br />
          <span className="mark">
            <Words text={second} from={1 + first.split(' ').length} />
          </span>
        </h1>
        <p className="rise mx-auto mt-7 max-w-xl text-lg opacity-80 [animation-delay:600ms]">
          {intro}
        </p>
        <div className="rise mt-8 flex flex-col justify-center gap-4 [animation-delay:750ms] sm:flex-row">
          <a href="/signup" className="btn btn-primary">
            Get started
          </a>
          <a href={action.href} className="btn">
            {action.label}
          </a>
        </div>
      </div>
      <div className="stage-in">
        <div data-hero-stage>
          <Preview start={start} />
        </div>
      </div>
    </header>
  );
}
