'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Dashboard } from '@/components/product-preview/dashboard';

const Scene = dynamic(() => import('@/components/3d/workflow-scene'), { ssr: false });
const full = '(min-width: 1024px) and (prefers-reduced-motion: no-preference)';

export function Hero() {
  const root = useRef<HTMLElement>(null);
  const [three, setThree] = useState(false);

  useEffect(() => {
    const gl = window.matchMedia(full).matches && !!document.createElement('canvas').getContext('webgl2');
    setThree(gl);
    gsap.registerPlugin(ScrollTrigger);
    const mm = gsap.matchMedia(root);
    mm.add(full, () => {
      gsap.from('[data-float]', { y: 40, stagger: 0.08, duration: 0.7, ease: 'power3.out' });
      gsap.fromTo('[data-stage]', { rotateX: 12, transformPerspective: 1400 }, { rotateX: 0, ease: 'none', scrollTrigger: { trigger: '[data-stage]', start: 'top 85%', end: 'top 25%', scrub: true } });
    });
    return () => mm.revert();
  }, []);

  return (
    <section ref={root} className="wrap pt-14 lg:pt-20">
      <div className="grid items-center gap-8 lg:grid-cols-[3fr_2fr]">
        <div>
          <p className="mb-4 font-semibold text-(--accent)">The workspace for teams that deliver</p>
          <h1 className="text-(length:--text-display) leading-[1.02] font-extrabold tracking-tight text-balance">Great teams don’t just stay busy. They make progress.</h1>
          <p className="mt-6 max-w-xl text-lg opacity-80">Plan projects, organize tasks, coordinate teams, and keep every responsibility moving forward, all from one connected workspace.</p>
          <div className="mt-8 flex flex-col gap-4 sm:flex-row">
            <a href="/signup" className="btn btn-primary">Get started</a>
            <a href="#platform" className="btn">Explore the platform</a>
          </div>
        </div>
        <div className="hidden lg:block">
          <div className="h-72">
            {three ? <Scene /> : (
              <div aria-hidden className="flex h-full items-end justify-around pb-6">
                {[1, 2, 3, 4].map((n) => <span key={n} className={`size-14 border-2 border-(--line) ${n === 4 ? 'bg-(--primary)' : 'bg-(--surface)'}`} style={{ marginBottom: n * 32 }} />)}
              </div>
            )}
          </div>
          <ol className="flex justify-around text-sm font-semibold">{['Plan', 'Assign', 'Execute', 'Review'].map((x) => <li key={x}>{x}</li>)}</ol>
        </div>
      </div>
      <div id="platform" className="scroll-mt-24 pt-16"><div data-stage><Dashboard /></div></div>
    </section>
  );
}
