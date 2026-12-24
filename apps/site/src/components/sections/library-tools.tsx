'use client';

import { useState } from 'react';

export function FaqSearch({ items }: { items: [string, string][] }) {
  const [query, setQuery] = useState('');
  const found = items.filter((item) => item.join(' ').toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="mx-auto max-w-3xl">
      <input
        type="search"
        aria-label="Search questions"
        placeholder="Search questions"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="min-h-14 w-full rounded-xl border-2 border-(--line) bg-(--surface) px-5 text-lg"
      />
      <p role="status" className="my-4 text-sm opacity-70">
        {found.length} answers
      </p>
      {found.map(([question, answer]) => (
        <details key={question} className="faq border-t border-(--line)">
          <summary className="flex cursor-pointer items-center justify-between gap-6 py-6">
            <span className="display text-xl md:text-2xl">{question}</span>
            <span aria-hidden className="faq-mark">
              +
            </span>
          </summary>
          <p className="rise pb-7 text-lg leading-8 opacity-80">{answer}</p>
        </details>
      ))}
    </div>
  );
}

export function CopyCards({ items }: { items: [string, string][] }) {
  const [copied, setCopied] = useState('');
  return (
    <ul className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
      {items.map(([name, body]) => (
        <li key={name} className="panel lift flex flex-col p-6!">
          <h3 className="display text-2xl">{name}</h3>
          <pre className="my-4 flex-1 font-sans leading-7 whitespace-pre-wrap opacity-80">
            {body}
          </pre>
          <button
            type="button"
            className="btn cursor-pointer self-start"
            onClick={() =>
              navigator.clipboard.writeText(body).then(
                () => setCopied(name),
                () => setCopied(`failed:${name}`),
              )
            }
          >
            {copied === name
              ? 'Copied ✓'
              : copied === `failed:${name}`
                ? 'Select the text to copy'
                : 'Copy'}
          </button>
        </li>
      ))}
    </ul>
  );
}
