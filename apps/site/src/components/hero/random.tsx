'use client';

import { usePathname } from 'next/navigation';
import { useLayoutEffect, useRef } from 'react';

const between = (min: number, max: number) => min + Math.random() * (max - min);
const shuffle = <T,>(list: T[]) =>
  list
    .map((value) => ({ value, order: Math.random() }))
    .sort((a, b) => a.order - b.order)
    .map(({ value }) => value);

const shapes = ['50%', '0 100% 0 0', '100% 0', '100% 0 0 100%', '0 100% 100% 0', '2rem'];
const colours = ['var(--primary)', 'var(--accent)'];

/** Background shapes, rearranged on each visit and each page. */
export function Deco() {
  const root = useRef<HTMLDivElement>(null);
  const path = usePathname();

  useLayoutEffect(() => {
    const node = root.current!;
    const [ring, ...solids] = Array.from(node.querySelectorAll<HTMLElement>('b'));
    // The ring is faint, so it may sit left, centre or right.
    const centre = shuffle(['-10%', '50%', '110%'])[0]!;
    Object.assign(ring!.style, {
      left: `calc(${centre} - 35rem)`,
      top: `${between(-30, 0)}rem`,
    });
    // Solid shapes stay on the edges, away from the text.
    const sides = shuffle(['left', 'right']);
    const tint = shuffle(colours);
    solids.forEach((solid, i) => {
      const size = between(10, 18);
      Object.assign(solid.style, {
        left: '',
        right: '',
        [sides[i]!]: `${-size / 2}rem`,
        top: `${between(4, 34)}rem`,
      });
      Object.assign((solid.firstElementChild as HTMLElement).style, {
        width: `${size}rem`,
        height: `${size}rem`,
        borderRadius: shuffle(shapes)[0]!,
        background: tint[i]!,
      });
    });
    node.dataset.ready = 'true';
  }, [path]);

  return (
    <div ref={root} aria-hidden className="deco">
      <b data-parallax="140">
        <i />
      </b>
      <b data-parallax="-120">
        <i />
      </b>
      <b data-parallax="180">
        <i />
      </b>
    </div>
  );
}

const spots = [
  { top: '-1.25rem', left: '2%' },
  { top: '-1.25rem', right: '2%' },
  { top: '-1.25rem', left: '42%' },
  { top: '45%', left: '0.5%' },
  { top: '45%', right: '0.5%' },
  { bottom: '2.5rem', left: '3%' },
  { bottom: '2.5rem', right: '3%' },
];

/** Floating labels pinned to random spots around the preview. */
export function FloatingChips({ items }: { items: string[] }) {
  const root = useRef<HTMLDivElement>(null);
  const path = usePathname();

  useLayoutEffect(() => {
    const picked = shuffle(spots);
    root.current!.querySelectorAll<HTMLElement>('p').forEach((chip, i) => {
      Object.assign(chip.style, { top: '', right: '', bottom: '', left: '' }, picked[i]);
    });
    root.current!.dataset.ready = 'true';
  }, [path, items]);

  return (
    <div ref={root} aria-hidden className="floating hidden lg:block">
      {items.slice(0, 3).map((item, i) => (
        <p key={item} className="chip" style={{ animationDelay: `${1 + i * 0.3}s, ${-i * 1.5}s` }}>
          <b>{item}</b>
        </p>
      ))}
    </div>
  );
}
