'use client';

import { Input } from '@/components/ui/input';

import Link from 'next/link';
import { useState } from 'react';

export function Explorer({ items }: { items: [string, string][] }) {
  const [active, setActive] = useState(0);
  return (
    <div className="grid gap-4 md:grid-cols-[1fr_2fr]">
      <div className="flex flex-col gap-2">
        {items.map(([title], i) => (
          <button
            key={title}
            type="button"
            aria-pressed={i === active}
            onClick={() => setActive(i)}
            onMouseEnter={() => setActive(i)}
            className={`min-h-12 cursor-pointer rounded-lg border px-4 text-left font-bold transition-all ${i === active ? 'translate-x-2 border-(--primary) bg-(--primary) text-(--on-primary)' : 'border-(--line)'}`}
          >
            {title}
          </button>
        ))}
      </div>
      <div key={active} aria-live="polite" className="panel rise grid content-center p-8!">
        <p className="display text-6xl text-(--primary-text)">0{active + 1}</p>
        <p className="display mt-6 text-3xl">{items[active]![1]}</p>
      </div>
    </div>
  );
}

export function Finder({
  items,
  noun = 'features',
}: {
  items: { title: string; text: string; href: string }[];
  noun?: string;
}) {
  const [query, setQuery] = useState('');
  const found = items.filter((x) =>
    `${x.title} ${x.text}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <label className="block max-w-md font-bold">
        Find in {noun}
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Type to filter"
          className="mt-2 rounded-lg bg-(--surface) px-4 font-normal"
        />
      </label>
      <p role="status" className="mt-3 mb-6 text-sm opacity-70">
        {found.length} of {items.length} {noun}
      </p>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {found.map((x) => (
          <li key={x.href} className="rise">
            <Link href={x.href} className="panel lift block h-full">
              <h3 className="display text-2xl">{x.title}</h3>
              <p className="mt-3 opacity-75">{x.text}</p>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
