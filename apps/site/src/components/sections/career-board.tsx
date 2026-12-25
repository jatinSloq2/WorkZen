'use client';

import { useState } from 'react';
import { openings } from '@/content/company';
import { habits, hiring } from '@/content/company-pages';

const sizes = ['md:col-span-4', 'md:col-span-2', 'md:col-span-2', 'md:col-span-2', 'md:col-span-2'];

export function Habits() {
  return (
    <ul className="grid gap-4 md:grid-cols-6">
      {habits.map(([title, text], i) => (
        <li
          key={title}
          data-reveal
          className={`lift rounded-3xl border-2 border-(--line) p-8 ${sizes[i]} ${i === 0 ? 'bg-(--primary) text-(--on-primary)' : 'bg-(--surface)'}`}
        >
          <h3 className="display text-3xl md:text-4xl">{title}</h3>
          <p className="mt-10 text-lg leading-8">{text}</p>
        </li>
      ))}
    </ul>
  );
}

export function Journey() {
  const [at, setAt] = useState(0);
  return (
    <div>
      <ol className="grid gap-2 sm:grid-cols-4">
        {hiring.map((step, i) => (
          <li key={step.title}>
            <button
              type="button"
              aria-pressed={i === at}
              onClick={() => setAt(i)}
              className="w-full cursor-pointer text-left"
            >
              <span
                className={`block h-2 rounded transition-colors ${i <= at ? 'bg-(--primary)' : 'bg-(--line)'}`}
              />
              <span className="display mt-3 block text-xl">
                {i + 1}. {step.title}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <div
        key={at}
        aria-live="polite"
        className="rise mt-8 grid gap-6 rounded-3xl border-2 border-(--line) bg-(--surface) p-8 md:grid-cols-[2fr_1fr] md:p-12"
      >
        <p className="text-2xl leading-10">{hiring[at]!.text}</p>
        <ul className="space-y-3">
          {hiring[at]!.rows.map((r) => (
            <li
              key={r}
              className="rounded-full border-2 border-(--accent) px-5 py-3 text-center font-bold"
            >
              {r}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function RoleBoard() {
  return (
    <div className="rounded-3xl border-2 border-(--foreground) bg-(--surface) p-6 shadow-(--shadow-neo)">
      <p className="font-mono text-sm text-(--accent)">{openings.length} open roles</p>
      {openings.map((o) => (
        <a key={o.title} href="#apply" className="row border-t border-(--line)">
          <span className="font-mono text-sm">{o.type}</span>
          <span className="display text-2xl">
            {o.title} · {o.location}
          </span>
        </a>
      ))}
      {!openings.length && (
        <>
          <p className="display mt-3 text-3xl">No open roles right now.</p>
          <p className="mt-2 opacity-80">You can still send an open application.</p>
        </>
      )}
      <a href="#apply" className="btn btn-primary mt-6">
        Introduce yourself
      </a>
    </div>
  );
}
