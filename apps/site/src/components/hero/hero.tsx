import { Preview } from './preview';

/** Headline words rise one after another. */
function Words({ text, from }: { text: string; from: number }) {
  return text.split(' ').map((word, i) => (
    <span key={word + i}>
      <span className="word"><span style={{ animationDelay: `${(from + i) * 70}ms` }}>{word}</span></span>{' '}
    </span>
  ));
}

const chips: [string, string, string][] = [
  ['Blocker raised', 'Invite email link', 'left-[3%] top-[17rem]'],
  ['Task done', 'Page layouts approved', 'right-[3%] top-[19rem]'],
  ['New owner', 'Ravi has offline list', 'left-[7%] top-[24rem]'],
  ['Due Friday', 'Launch email', 'right-[8%] top-[26rem]'],
];

export function Hero() {
  return (
    <section className="hero">
      <div aria-hidden className="hero-geo">
        <b data-parallax="140"><i /></b>
        <b data-parallax="-160"><i /></b>
        <b data-parallax="220"><i /></b>
      </div>
      <div aria-hidden className="hidden min-[1360px]:block">
        {chips.map(([tag, text, place], i) => (
          <p key={tag} className={`chip ${place}`} style={{ animationDelay: `${0.9 + i * 0.2}s, ${-i * 1.3}s` }}>
            <span className="block text-xs text-(--accent)">{tag}</span>
            <b>{text}</b>
          </p>
        ))}
      </div>
      <div className="relative mx-auto max-w-[84rem] px-5 text-center">
        <p className="rise font-mono text-sm text-(--accent)">The workspace for teams that deliver</p>
        <h1 className="display mt-5 text-[clamp(2.6rem,5.8vw,5.75rem)] leading-[0.95]">
          <Words text="Great teams don’t stay busy." from={1} />
          <br />
          <span className="mark"><Words text="They make progress." from={6} /></span>
        </h1>
        <p className="rise mx-auto mt-7 max-w-xl text-lg opacity-80 [animation-delay:600ms]">Plan projects, assign every task an owner and see what is stuck, all in one connected workspace.</p>
        <div className="rise mt-8 flex flex-col justify-center gap-4 [animation-delay:750ms] sm:flex-row">
          <a href="/signup" className="btn btn-primary">Get started</a>
          <a href="#platform" className="btn">Explore the platform</a>
        </div>
      </div>

      <div className="stage-in"><div data-hero-stage><Preview /></div></div>
    </section>
  );
}
