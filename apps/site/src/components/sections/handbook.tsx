'use client';

import { useState } from 'react';
import { chapters } from '@/content/handbook';

const total = chapters.reduce((sum, c) => sum + c.checks.length, 0);

/** Long-form guide with a sticky contents list and a checklist that tracks progress. */
export function Handbook() {
  const [done, setDone] = useState<string[]>([]);
  const toggle = (item: string) =>
    setDone(done.includes(item) ? done.filter((x) => x !== item) : [...done, item]);

  return (
    <div className="wrap grid gap-10 pt-(--space-section) lg:grid-cols-[18rem_1fr]">
      <nav aria-label="Chapters" className="panel self-start lg:sticky lg:top-24">
        <p className="font-bold" role="status">
          {done.length} of {total} habits ticked
        </p>
        <span className="my-3 block h-2 rounded bg-(--line)">
          <span
            className="block h-full rounded bg-(--primary) transition-[width]"
            style={{ width: `${(done.length / total) * 100}%` }}
          />
        </span>
        <ol className="space-y-1 text-sm">
          {chapters.map((c, i) => (
            <li key={c.title}>
              <a
                href={`#chapter-${i + 1}`}
                className="flex justify-between gap-2 py-1.5 hover:text-(--primary-text)"
              >
                {i + 1}. {c.title}
                <span aria-hidden>{c.checks.every((x) => done.includes(x)) ? '✓' : ''}</span>
              </a>
            </li>
          ))}
        </ol>
      </nav>
      <div className="max-w-3xl">
        {chapters.map((c, i) => (
          <article
            key={c.title}
            id={`chapter-${i + 1}`}
            className="scroll-mt-24 border-t-2 border-(--line) py-12"
          >
            <p className="display text-6xl text-(--primary-text)">
              {String(i + 1).padStart(2, '0')}
            </p>
            <h2 className="display mt-3 text-3xl md:text-4xl">{c.title}</h2>
            {c.text.map((p) => (
              <p key={p} className="mt-5 text-lg leading-8 opacity-85">
                {p}
              </p>
            ))}
            <fieldset className="panel mt-8 p-6!">
              <legend className="px-2 font-bold">Check your team</legend>
              {c.checks.map((x) => (
                <label key={x} className="flex min-h-11 cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    checked={done.includes(x)}
                    onChange={() => toggle(x)}
                    className="size-5 accent-(--primary)"
                  />
                  {x}
                </label>
              ))}
            </fieldset>
          </article>
        ))}
      </div>
    </div>
  );
}
