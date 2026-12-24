'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Demo } from './demos';

export function ToolTabs({ items }: { items: [string, string][] }) {
  const [id, setId] = useState(items[0]![0]);
  return (
    <div className="panel p-6! md:p-10!">
      <div className="mb-8 flex flex-wrap gap-2">
        {items.map(([slug, label]) => (
          <button
            key={slug}
            type="button"
            aria-pressed={id === slug}
            onClick={() => setId(slug)}
            className={`btn cursor-pointer ${id === slug ? 'btn-primary' : ''}`}
          >
            {label}
          </button>
        ))}
      </div>
      <Demo key={id} id={id} />
      <Link href={`/features/${id}`} className="mt-6 inline-block font-bold underline">
        Read about this feature
      </Link>
    </div>
  );
}

export function TeamPicker({
  teams,
}: {
  teams: { slug: string; name: string; headline: string; problem: string }[];
}) {
  const [active, setActive] = useState(0);
  const team = teams[active]!;
  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
      <div className="flex flex-col gap-2">
        {teams.map((t, i) => (
          <button
            key={t.slug}
            type="button"
            aria-pressed={i === active}
            onClick={() => setActive(i)}
            className={`min-h-12 cursor-pointer rounded-lg border px-4 text-left font-bold ${i === active ? 'border-(--primary) bg-(--primary) text-(--on-primary)' : 'border-(--line)'}`}
          >
            {t.name}
          </button>
        ))}
      </div>
      <div
        key={team.slug}
        aria-live="polite"
        className="panel rise flex flex-col justify-center p-8! md:p-14!"
      >
        <p className="opacity-70">{team.problem}</p>
        <h3 className="display mt-4 text-4xl md:text-5xl">{team.headline}</h3>
        <Link href={`/solutions/${team.slug}`} className="btn btn-primary mt-8 self-start">
          Explore {team.name.toLowerCase()}
        </Link>
      </div>
    </div>
  );
}
