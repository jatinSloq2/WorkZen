'use client';

import { useState } from 'react';
import { glossary, playbooks } from '@/content/support';

const startSteps = [
  ['Create your workspace', 'Sign up and name the workspace after your company or team.'],
  ['Invite your people', 'Send invitations and choose a role for each person.'],
  ['Add one real project', 'Pick something you are working on now, not a test.'],
  ['Give tasks an owner', 'Add five to ten tasks, each with one name and a date.'],
  ['Agree your stages', 'Keep it simple: to do, in progress, review, done.'],
  ['Hold a first review', 'After a week, look at what is finished, stuck and unowned.'],
];

export function Checklist() {
  const [done, setDone] = useState<number[]>([]);
  return (
    <>
      <p role="status" className="display text-3xl">
        {done.length} of {startSteps.length} done
      </p>
      <span className="mt-3 mb-8 block h-3 rounded bg-(--line)">
        <span
          className="block h-full rounded bg-(--primary) transition-[width]"
          style={{ width: `${(done.length / startSteps.length) * 100}%` }}
        />
      </span>
      <ol className="space-y-3">
        {startSteps.map(([title, text], i) => (
          <li key={title}>
            <label
              className={`flex cursor-pointer items-start gap-4 rounded-2xl border-2 p-6 transition-colors ${done.includes(i) ? 'border-(--primary)' : 'border-(--line)'}`}
            >
              <input
                type="checkbox"
                className="mt-1 size-6 accent-(--primary)"
                checked={done.includes(i)}
                onChange={() =>
                  setDone(done.includes(i) ? done.filter((x) => x !== i) : [...done, i])
                }
              />
              <span>
                <span className="display block text-2xl">{title}</span>
                <span className="opacity-80">{text}</span>
              </span>
            </label>
          </li>
        ))}
      </ol>
    </>
  );
}

export function PlaybookPicker() {
  const [at, setAt] = useState(0);
  const [kind, title, ...steps] = playbooks[at]!;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_2fr]">
      <ul className="space-y-2">
        {playbooks.map(([, name], i) => (
          <li key={name}>
            <button
              type="button"
              aria-pressed={i === at}
              onClick={() => setAt(i)}
              className={`btn w-full cursor-pointer text-left ${i === at ? 'btn-primary' : ''}`}
            >
              {name}
            </button>
          </li>
        ))}
      </ul>
      <div
        key={at}
        className="rise rounded-3xl border-2 border-(--line) bg-(--surface) p-8 md:p-12"
      >
        <p className="font-mono text-sm text-(--accent)">{kind}</p>
        <h2 className="display mt-2 text-4xl">{title}</h2>
        <ol className="mt-8 border-l-2 border-(--primary) pl-6">
          {steps.map((step, i) => (
            <li key={step} className="py-3 text-lg">
              <b className="mr-3 text-(--primary-text)">{i + 1}</b>
              {step}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

export function GlossaryList() {
  const [query, setQuery] = useState('');
  const found = [...glossary]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .filter((g) => g.join(' ').toLowerCase().includes(query.toLowerCase()));
  return (
    <>
      <input
        type="search"
        aria-label="Search the glossary"
        placeholder="Search a word"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="min-h-14 w-full rounded-xl border-2 border-(--line) bg-(--surface) px-5 text-lg"
      />
      <dl className="mt-8 border-b-2 border-(--line)">
        {found.map(([word, meaning]) => (
          <div
            key={word}
            className="grid gap-2 border-t-2 border-(--line) py-7 md:grid-cols-[1fr_2fr]"
          >
            <dt className="display text-3xl">{word}</dt>
            <dd className="text-lg leading-8 opacity-80">{meaning}</dd>
          </div>
        ))}
      </dl>
      {!found.length && (
        <p role="status" className="mt-4">
          No matching word.
        </p>
      )}
    </>
  );
}

export function Swatches() {
  const [copied, setCopied] = useState('');
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {[
        ['Lime', '#B6FF3B'],
        ['Violet', '#A78BFA'],
        ['Night', '#0B0D12'],
        ['Cloud', '#F4F6FA'],
      ].map(([name, hex]) => (
        <li key={hex}>
          <button
            type="button"
            onClick={() =>
              navigator.clipboard.writeText(hex!).then(
                () => setCopied(hex!),
                () => {},
              )
            }
            className="lift w-full cursor-pointer overflow-hidden rounded-2xl border-2 border-(--line) text-left"
          >
            <span className="block h-36" style={{ background: hex }} />
            <span className="block p-4">
              <b className="display block text-xl">{name}</b>
              {copied === hex ? 'Copied ✓' : hex}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
