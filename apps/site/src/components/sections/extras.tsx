'use client';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Input } from '@/components/ui/input';

import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { features, solutions } from '@/content/routes';
import { helpTopics } from '@/content/support';

/** Counts come from the site’s own content, never from usage claims. */
const stats: [number, string][] = [
  [Object.keys(features).length, 'feature areas'],
  [Object.keys(solutions).length, 'team types covered'],
  [helpTopics.length, 'help answers'],
  [4, 'stages: plan, assign, execute, review'],
];

export function Stats() {
  const root = useRef<HTMLDListElement>(null);
  useEffect(() => {
    const mm = gsap.matchMedia(root);
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      const watch = new IntersectionObserver(([entry]) => {
        if (!entry?.isIntersecting) return;
        watch.disconnect();
        gsap.utils.toArray<HTMLElement>('[data-count]').forEach((el) => {
          gsap.from(el, {
            textContent: 0,
            duration: 1.4,
            ease: 'power2.out',
            snap: { textContent: 1 },
          });
        });
      });
      watch.observe(root.current!);
      return () => watch.disconnect();
    });
    return () => mm.revert();
  }, []);
  return (
    <dl ref={root} className="wrap grid gap-4 pt-(--space-section) sm:grid-cols-2 lg:grid-cols-4">
      {stats.map(([value, label]) => (
        <div key={label} data-reveal className="panel lift flex flex-col p-6!">
          <dt className="order-2 opacity-75">{label}</dt>
          <dd data-count className="display text-6xl text-(--accent) tabular-nums">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function HelpCenter() {
  const [query, setQuery] = useState('');
  const found = helpTopics.filter((t) => t.join(' ').toLowerCase().includes(query.toLowerCase()));
  const groups = [...new Set(found.map((t) => t[0]))];
  return (
    <div>
      <Input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Search help"
        placeholder="Search help, for example password"
        className="max-w-xl rounded-(--radius-panel) border bg-(--surface) px-4"
      />
      <p role="status" className="mt-2 text-sm opacity-70">
        {found.length} answers
      </p>
      <div className="mt-6 grid items-start gap-4 md:grid-cols-2">
        {groups.map((group) => (
          <section key={group} className="panel">
            <h3 className="display mb-2 text-2xl">{group}</h3>
            <Accordion type="multiple">
              {found
                .filter((t) => t[0] === group)
                .map(([, title, text]) => (
                  <AccordionItem key={title} value={title!} className="border-t border-(--line)">
                    <AccordionTrigger
                      className="py-3 font-semibold"
                      mark={<span aria-hidden>▾</span>}
                    >
                      {title}
                    </AccordionTrigger>
                    <AccordionContent className="pb-4 opacity-80">{text}</AccordionContent>
                  </AccordionItem>
                ))}
            </Accordion>
          </section>
        ))}
      </div>
    </div>
  );
}
