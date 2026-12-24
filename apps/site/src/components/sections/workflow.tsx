'use client';

import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

// Pin only on screens tall enough to show the heading and all four steps. Keep in step with the classes below.
const PINNED =
  '(min-width: 1024px) and (min-height: 600px) and (prefers-reduced-motion: no-preference)';

const steps = [
  {
    name: 'Plan',
    text: 'Define the deliverable and where it belongs.',
    owner: 'Unassigned',
    status: 'Draft',
    value: 10,
  },
  {
    name: 'Assign',
    text: 'Give it one clear owner and a priority.',
    owner: 'Ravi',
    status: 'To do',
    value: 30,
  },
  {
    name: 'Execute',
    text: 'Track progress and raise blockers early.',
    owner: 'Ravi',
    status: 'In progress',
    value: 70,
  },
  {
    name: 'Review',
    text: 'Check the outcome and close the loop.',
    owner: 'Meera',
    status: 'Done',
    value: 100,
  },
];

export function Workflow() {
  const track = useRef<HTMLDivElement>(null);
  const pin = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const step = steps[active]!;

  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const mm = gsap.matchMedia();
    mm.add(PINNED, () => {
      // Starts when the block sticks (96px is top-24) and ends when it lets go.
      ScrollTrigger.create({
        trigger: track.current,
        start: 'top 96px',
        end: () => `+=${track.current!.offsetHeight - pin.current!.offsetHeight}`,
        invalidateOnRefresh: true,
        onUpdate: (s) => setActive(Math.min(3, Math.floor(s.progress * 4))),
      });
    });
    return () => mm.revert();
  }, []);

  return (
    <section className="wrap scroll-mt-24 pt-(--space-section)">
      <div
        ref={track}
        className="[@media(min-width:1024px)_and_(min-height:600px)_and_(prefers-reduced-motion:no-preference)]:h-[220vh]"
      >
        <div
          ref={pin}
          className="[@media(min-width:1024px)_and_(min-height:600px)_and_(prefers-reduced-motion:no-preference)]:sticky [@media(min-width:1024px)_and_(min-height:600px)_and_(prefers-reduced-motion:no-preference)]:top-24"
        >
          <div className="mb-5">
            <p className="mb-3 font-mono text-sm font-semibold text-(--accent)">HOW IT WORKS</p>
            <h2 className="display text-(length:--text-title) leading-tight text-balance">
              Follow one task from plan to review.
            </h2>
            <p className="mt-3 text-lg opacity-80">Scroll, or pick a step.</p>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <ol className="space-y-2">
              {steps.map((s, i) => (
                <li key={s.name}>
                  <button
                    type="button"
                    aria-current={active === i ? 'step' : undefined}
                    onClick={() => setActive(i)}
                    className={`panel w-full border-2! py-2! text-left transition-transform ${active === i ? 'translate-x-2 border-(--primary-text)!' : 'opacity-60'}`}
                  >
                    <span className="block text-lg font-bold">
                      <span className="mr-3 font-mono text-sm text-(--accent)">0{i + 1}</span>
                      {s.name}
                    </span>
                    <span className="block opacity-80">{s.text}</span>
                  </button>
                </li>
              ))}
            </ol>
            <div className="self-center [perspective:1200px]">
              <div
                key={active}
                className="flip panel border-2! p-6! shadow-(--shadow-neo)"
                aria-live="polite"
              >
                <p className="font-mono text-sm opacity-70">Task</p>
                <p className="mt-2 text-2xl font-extrabold">Fix invite email link</p>
                <dl className="mt-6 grid grid-cols-2 gap-4">
                  <div>
                    <dt className="text-sm opacity-70">Owner</dt>
                    <dd className="font-bold">{step.owner}</dd>
                  </div>
                  <div>
                    <dt className="text-sm opacity-70">Status</dt>
                    <dd className="font-bold text-(--primary-text)">{step.status}</dd>
                  </div>
                </dl>
                <div
                  role="progressbar"
                  aria-label="Task progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={step.value}
                  className="mt-6 h-3 rounded bg-(--line)"
                >
                  <div
                    className="h-full rounded bg-(--primary)"
                    style={{ width: `${step.value}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
