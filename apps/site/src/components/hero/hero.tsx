import { Preview } from './preview';

export function Hero() {
  return (
    <section className="hero">
      <div aria-hidden className="hero-geo"><i /><i /><i /></div>
      <div className="rise relative mx-auto max-w-[84rem] px-5 text-center">
        <p className="font-mono text-sm text-(--accent)">The workspace for teams that deliver</p>
        <h1 className="display mt-5 text-[clamp(2.6rem,5.8vw,5.75rem)] leading-[0.95]">Great teams don’t stay busy.<br /><span className="mark">They make progress.</span></h1>
        <p className="mx-auto mt-7 max-w-xl text-lg opacity-80">Plan projects, assign every task an owner and see what is stuck, all in one connected workspace.</p>
        <div className="mt-8 flex flex-col justify-center gap-4 sm:flex-row">
          <a href="/signup" className="btn btn-primary">Get started</a>
          <a href="#platform" className="btn">Explore the platform</a>
        </div>
      </div>

      <Preview />
    </section>
  );
}
