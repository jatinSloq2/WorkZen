'use client';

import { useState } from 'react';
import { Section } from './section';

const start: Record<string, number> = { Asha: 3, Ravi: 7, Meera: 2, Kabir: 4 };

export function Workload() {
  const [load, setLoad] = useState(start);
  const sorted = Object.entries(load).sort((a, b) => a[1] - b[1]);
  const [low, high] = [sorted[0]!, sorted[sorted.length - 1]!];
  const balanced = high[1] - low[1] <= 1;

  return (
    <Section
      eyebrow="ACCOUNTABILITY AND WORKLOAD"
      title="Everyone knows what they own. Everyone knows what’s next."
      intro="Spot an overloaded teammate and rebalance before a deadline slips."
    >
      <div data-reveal className="panel p-6! shadow-(--shadow-neo)">
        <div className="flex h-72 items-end gap-4 sm:gap-10">
          {Object.entries(load).map(([who, n]) => (
            <div key={who} className="flex h-full flex-1 flex-col justify-end text-center">
              <span className="mb-4 font-bold tabular-nums">{n} open</span>
              <div
                aria-hidden
                className={`relative mr-3 transition-[height] duration-500 ${n > 5 ? 'bg-(--accent)' : 'bg-(--primary)'}`}
                style={{ height: `${n * 10}%` }}
              >
                <i className="absolute -top-3 left-0 h-3 w-full origin-bottom-left -skew-x-45 bg-inherit brightness-125" />
                <i className="absolute top-0 -right-3 h-full w-3 origin-top-left -skew-y-45 bg-inherit brightness-60" />
              </div>
              <span className="mt-2">{who}</span>
            </div>
          ))}
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <button
            type="button"
            className="btn btn-primary"
            disabled={balanced}
            onClick={() => setLoad({ ...load, [high[0]]: high[1] - 1, [low[0]]: low[1] + 1 })}
          >
            Move one task
          </button>
          <button type="button" className="btn" onClick={() => setLoad(start)}>
            Reset
          </button>
          <p aria-live="polite">
            {balanced
              ? 'The work is balanced.'
              : `${high[0]} has ${high[1]} open tasks, ${low[0]} has ${low[1]}.`}
          </p>
        </div>
      </div>
    </Section>
  );
}
