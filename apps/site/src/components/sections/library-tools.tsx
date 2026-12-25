'use client';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Input } from '@/components/ui/input';

import { useState } from 'react';

export function FaqSearch({ items }: { items: [string, string][] }) {
  const [query, setQuery] = useState('');
  const found = items.filter((item) => item.join(' ').toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="mx-auto max-w-3xl">
      <Input
        type="search"
        aria-label="Search questions"
        placeholder="Search questions"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="min-h-14 rounded-xl bg-(--surface) px-5 text-lg"
      />
      <p role="status" className="my-4 text-sm opacity-70">
        {found.length} answers
      </p>
      <Accordion type="multiple">
        {found.map(([question, answer]) => (
          <AccordionItem key={question} value={question} className="border-t border-(--line)">
            <AccordionTrigger className="py-6">
              <span className="display text-xl md:text-2xl">{question}</span>
            </AccordionTrigger>
            <AccordionContent className="pb-7 text-lg leading-8 opacity-80">
              {answer}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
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
