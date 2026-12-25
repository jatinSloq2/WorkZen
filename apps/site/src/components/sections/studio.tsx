'use client';

import { useState } from 'react';
import { templateInfo } from '@/content/meta';
import { templates } from '@/content/library';
import { helpTopics } from '@/content/support';

export function Chips({
  options,
  value,
  onPick,
}: {
  options: string[];
  value: string;
  onPick: (v: string) => void;
}) {
  return (
    <div className="mb-6 flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={o === value}
          onClick={() => onPick(o)}
          className={`btn cursor-pointer ${o === value ? 'btn-primary' : ''}`}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

/** Pick a template on the left, fill it in on the right, then copy it. */
export function TemplateStudio() {
  const [group, setGroup] = useState('All');
  const [name, setName] = useState(templates[0]![0]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [status, setStatus] = useState('');
  const original = templates.find((t) => t[0] === name)![1];
  const value = drafts[name] ?? original;
  const [, when, tip] = templateInfo[name]!;
  const groups = ['All', ...new Set(Object.values(templateInfo).map((i) => i[0]))];
  const shown = templates.filter(([n]) => group === 'All' || templateInfo[n]![0] === group);

  return (
    <>
      <Chips options={groups} value={group} onPick={setGroup} />
      <div className="grid items-start gap-5 lg:grid-cols-[2fr_3fr]">
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
          {shown.map(([n]) => (
            <li key={n}>
              <button
                type="button"
                aria-pressed={n === name}
                onClick={() => {
                  setName(n);
                  setStatus('');
                }}
                className={`w-full cursor-pointer rounded-xl border-2 p-4 text-left transition-all ${n === name ? 'border-(--primary) bg-(--surface) lg:translate-x-2' : 'border-(--line) hover:border-(--accent)'}`}
              >
                <b className="display text-xl">{n}</b>
                <span className="block text-sm opacity-70">{templateInfo[n]![1]}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="panel p-6! shadow-(--shadow-neo) lg:sticky lg:top-24 md:p-8!">
          <h3 className="display text-3xl">{name}</h3>
          <p className="mt-1 opacity-75">{when}</p>
          <textarea
            aria-label={`${name} template`}
            value={value}
            onChange={(e) => setDrafts({ ...drafts, [name]: e.target.value })}
            rows={11}
            className="mt-5 w-full rounded-lg border border-(--line) bg-(--background) p-4 leading-8"
          />
          <p className="mt-3 rounded-lg border-l-4 border-(--accent) pl-4">
            <b>Tip:</b> {tip}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="btn btn-primary cursor-pointer"
              onClick={() =>
                navigator.clipboard.writeText(value).then(
                  () => setStatus('Copied ✓'),
                  () => setStatus('Select the text to copy it.'),
                )
              }
            >
              Copy
            </button>
            <button
              type="button"
              className="btn cursor-pointer"
              onClick={() => {
                setDrafts({ ...drafts, [name]: original });
                setStatus('');
              }}
            >
              Reset
            </button>
            <span role="status">{status}</span>
          </div>
        </div>
      </div>
    </>
  );
}

/** Topic tiles with a searchable list of answers. Used by help and FAQ. */
export function TopicBrowser({ items = helpTopics }: { items?: [string, string, string][] }) {
  const groups = [...new Set(items.map((t) => t[0]))];
  const [group, setGroup] = useState(groups[0]!);
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const q = query.trim().toLowerCase();
  const found = items.filter((t) => (q ? t.join(' ').toLowerCase().includes(q) : t[0] === group));

  return (
    <>
      <input
        type="search"
        aria-label="Search answers"
        placeholder="Search all answers"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="min-h-14 w-full rounded-xl border-2 border-(--line) bg-(--surface) px-5 text-lg focus:border-(--primary)"
      />
      <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {groups.map((g, i) => (
          <li key={g}>
            <button
              type="button"
              aria-pressed={!q && g === group}
              onClick={() => {
                setGroup(g);
                setQuery('');
              }}
              className={`tile panel lift h-full w-full cursor-pointer p-5! text-left ${!q && g === group ? 'border-(--primary)! shadow-(--shadow-neo)' : ''}`}
            >
              <i aria-hidden className={`tile-shape tile-shape-${i % 3}`} />
              <b className="display mt-16 block text-2xl">{g}</b>
              <span className="text-sm opacity-70">
                {items.filter((t) => t[0] === g).length} answers
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-10 flex items-center justify-between gap-4">
        <p role="status" className="display text-2xl">
          {q ? `${found.length} results` : group}
        </p>
        <button type="button" className="btn cursor-pointer" onClick={() => setAll(!all)}>
          {all ? 'Close all' : 'Open all'}
        </button>
      </div>
      <div className="mt-4 border-b border-(--line)">
        {found.map(([g, title, text]) => (
          <details key={`${title}${all}`} open={all} className="faq border-t border-(--line)">
            <summary className="flex cursor-pointer items-center justify-between gap-6 py-5">
              <span className="text-lg font-bold md:text-xl">
                {title}
                {q && <span className="ml-3 font-mono text-sm text-(--accent)">{g}</span>}
              </span>
              <span aria-hidden className="faq-mark">
                +
              </span>
            </summary>
            <p className="rise max-w-3xl pb-6 text-lg leading-8 opacity-80">{text}</p>
          </details>
        ))}
        {!found.length && (
          <p className="border-t border-(--line) py-6">
            No match. Try another word or use the contact page.
          </p>
        )}
      </div>
    </>
  );
}
