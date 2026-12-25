'use client';

import { useState } from 'react';
import { allPlaybooks, allTerms, startDetail } from '@/content/deep';

export function Lexicon() {
  const [query, setQuery] = useState('');
  const found = allTerms.filter((t) => t.join(' ').toLowerCase().includes(query.toLowerCase()));
  const letters = [...new Set(found.map((t) => t[0][0]!))];
  return (
    <div className="wrap pt-10">
      <div className="sticky top-20 z-20 rounded-2xl border-2 border-(--line) bg-(--surface) p-3">
        <input
          type="search"
          aria-label="Search terms"
          placeholder={`Search ${allTerms.length} terms`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="min-h-12 w-full bg-transparent px-3 text-lg"
        />
        <nav aria-label="Letters" className="flex flex-wrap gap-1">
          {letters.map((l) => (
            <a
              key={l}
              href={`#letter-${l}`}
              className="grid size-9 place-items-center rounded font-bold hover:bg-(--primary) hover:text-(--on-primary)"
            >
              {l}
            </a>
          ))}
        </nav>
      </div>
      {letters.map((l) => (
        <section
          key={l}
          id={`letter-${l}`}
          className="grid scroll-mt-52 gap-4 border-b-2 border-(--line) py-10 md:grid-cols-[8rem_1fr]"
        >
          <h2 className="display text-8xl text-(--primary-text)">{l}</h2>
          <dl className="grid gap-6 md:grid-cols-2">
            {found
              .filter((t) => t[0][0] === l)
              .map(([word, meaning]) => (
                <div key={word}>
                  <dt className="display text-2xl">{word}</dt>
                  <dd className="mt-2 leading-7 opacity-80">{meaning}</dd>
                </div>
              ))}
          </dl>
        </section>
      ))}
      {!found.length && (
        <p role="status" className="py-8">
          No matching term.
        </p>
      )}
    </div>
  );
}

export function PlayDeck() {
  const kinds = ['All', ...new Set(allPlaybooks.map((p) => p[0]))];
  const [kind, setKind] = useState('All');
  const [done, setDone] = useState<string[]>([]);
  return (
    <>
      <div className="mb-8 flex flex-wrap gap-2">
        {kinds.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={k === kind}
            onClick={() => setKind(k)}
            className={`btn cursor-pointer ${k === kind ? 'btn-primary' : ''}`}
          >
            {k}
          </button>
        ))}
      </div>
      <div className="columns-1 gap-5 md:columns-2 lg:columns-3">
        {allPlaybooks
          .filter((p) => kind === 'All' || p[0] === kind)
          .map(([type, title, ...steps]) => (
            <article
              key={title}
              className="rise mb-5 break-inside-avoid rounded-3xl border-2 border-(--line) bg-(--surface) p-6"
            >
              <p className="font-mono text-sm text-(--accent)">
                {type} · {steps.filter((s) => done.includes(title + s)).length}/{steps.length}
              </p>
              <h2 className="display mt-2 mb-4 text-2xl">{title}</h2>
              {steps.map((s) => (
                <label
                  key={s}
                  className="flex cursor-pointer gap-3 border-t border-(--line) py-3 has-checked:opacity-50"
                >
                  <input
                    type="checkbox"
                    className="mt-1 size-5 shrink-0 accent-(--primary)"
                    checked={done.includes(title + s)}
                    onChange={() =>
                      setDone(
                        done.includes(title + s)
                          ? done.filter((x) => x !== title + s)
                          : [...done, title + s],
                      )
                    }
                  />
                  {s}
                </label>
              ))}
            </article>
          ))}
      </div>
    </>
  );
}

export function Onboarding() {
  const [done, setDone] = useState<number[]>([]);
  return (
    <ol className="relative border-l-4 border-(--line) pl-8 md:pl-14">
      {startDetail.map(([title, text, tips], i) => (
        <li key={title} data-reveal className="relative pb-16">
          <button
            type="button"
            aria-pressed={done.includes(i)}
            aria-label={`Mark step ${i + 1} done`}
            onClick={() => setDone(done.includes(i) ? done.filter((x) => x !== i) : [...done, i])}
            className={`display absolute top-0 -left-14 grid size-12 cursor-pointer place-items-center rounded-full border-4 text-xl md:-left-[5rem] ${done.includes(i) ? 'border-(--primary) bg-(--primary) text-(--on-primary)' : 'border-(--line) bg-(--background)'}`}
          >
            {done.includes(i) ? '✓' : i + 1}
          </button>
          <h2 className="display text-3xl md:text-4xl">{title}</h2>
          <p className="mt-4 max-w-2xl text-lg leading-8 opacity-85">{text}</p>
          <ul className="mt-5 grid gap-3 md:grid-cols-3">
            {tips.map((tip) => (
              <li key={tip} className="rounded-xl border border-(--line) bg-(--surface) p-4">
                {tip}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

export function Tabs({ items }: { items: [string, string, string[]][] }) {
  const [at, setAt] = useState(0);
  const [, text, list] = items[at]!;
  return (
    <div className="overflow-hidden rounded-3xl border-2 border-(--foreground) shadow-(--shadow-neo)">
      <div className="grid md:grid-cols-3">
        {items.map(([name], i) => (
          <button
            key={name}
            type="button"
            aria-pressed={i === at}
            onClick={() => setAt(i)}
            className={`display min-h-20 cursor-pointer border-b-2 border-(--line) text-2xl ${i === at ? 'bg-(--primary) text-(--on-primary)' : 'bg-(--surface)'}`}
          >
            {name}
          </button>
        ))}
      </div>
      <div key={at} className="rise grid gap-8 bg-(--surface) p-8 md:grid-cols-2 md:p-12">
        <p className="text-2xl leading-10">{text}</p>
        <ul>
          {list.map((l) => (
            <li key={l} className="border-t border-(--line) py-4 text-lg">
              → {l}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
