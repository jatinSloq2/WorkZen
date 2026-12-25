'use client';

import { useEffect, useRef, useState } from 'react';

export function Story({
  chapters,
}: {
  chapters: { title: string; text: string; rows: string[] }[];
}) {
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const seen = new IntersectionObserver(
      (es) =>
        es.forEach((e) => {
          if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.i));
        }),
      { rootMargin: '-45% 0px -45% 0px' },
    );
    root.current?.querySelectorAll('[data-i]').forEach((n) => seen.observe(n));
    return () => seen.disconnect();
  }, []);
  const screen = (i: number) => (
    <ul className="space-y-3">
      {chapters[i]!.rows.map((r) => (
        <li
          key={r}
          className="rise rounded-lg border border-(--line) bg-(--background) p-4 font-semibold"
        >
          {r}
        </li>
      ))}
    </ul>
  );
  return (
    <div ref={root} className="grid gap-10 lg:grid-cols-2">
      <div>
        {chapters.map((c, i) => (
          <article
            key={c.title}
            data-i={i}
            className={`py-10 transition-opacity lg:min-h-[60vh] ${i === active ? '' : 'lg:opacity-40'}`}
          >
            <p className="display text-6xl text-(--primary-text)">0{i + 1}</p>
            <h3 className="display mt-4 text-3xl">{c.title}</h3>
            <p className="mt-4 text-lg leading-8 opacity-80">{c.text}</p>
            <div className="mt-5 lg:hidden">{screen(i)}</div>
          </article>
        ))}
      </div>
      <div className="hidden lg:block">
        <div aria-hidden className="panel sticky top-28 min-h-80 p-8! shadow-(--shadow-neo)">
          <div className="mb-6 flex gap-2">
            {chapters.map((c, i) => (
              <span
                key={c.title}
                className={`h-2 flex-1 rounded ${i <= active ? 'bg-(--primary)' : 'bg-(--line)'}`}
              />
            ))}
          </div>
          <p className="display mb-5 text-2xl">{chapters[active]!.title}</p>
          <div key={active}>{screen(active)}</div>
        </div>
      </div>
    </div>
  );
}

export function Shift({ items }: { items: [string, string][] }) {
  const [on, setOn] = useState(false);
  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={() => setOn(!on)}
        className="btn mb-6 cursor-pointer"
      >
        {on ? 'With Workhuddle ✓' : 'Without Workhuddle: switch it on'}
      </button>
      <ul aria-live="polite" className="grid gap-4 md:grid-cols-2">
        {items.map(([before, after]) => (
          <li
            key={before}
            className={`rounded-(--radius-panel) border-2 p-8 transition-all duration-500 ${on ? 'border-(--primary)' : 'border-dashed border-(--line) md:odd:-rotate-1 md:even:rotate-1'}`}
          >
            <p className="display text-2xl">{on ? after : before}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
