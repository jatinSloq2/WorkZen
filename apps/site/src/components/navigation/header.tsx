'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { menus } from '@/content/nav';
import { ThemeToggle } from './theme-toggle';
import { Logo } from '@/components/ui/logo';

export function Header() {
  const [open, setOpen] = useState<string | null>(null);
  const [mobile, setMobile] = useState(false);
  const [solid, setSolid] = useState(false);
  const [hover, setHover] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const close = () => {
    setOpen(null);
    setMobile(false);
  };

  useEffect(() => {
    const scroll = () => setSolid(window.scrollY > 16);
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      ref.current?.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus();
      close();
    };
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    scroll();
    window.addEventListener('scroll', scroll, { passive: true });
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', outside);
    return () => {
      window.removeEventListener('scroll', scroll);
      window.removeEventListener('keydown', key);
      window.removeEventListener('pointerdown', outside);
    };
  }, []);

  const list = (links: [string, string][]) =>
    links.map(([label, href]) => (
      <li key={href}>
        <Link href={href} onClick={close} className="block rounded px-3 py-2 hover:bg-(--line)/40">
          {label}
        </Link>
      </li>
    ));

  return (
    <header
      ref={ref}
      className="sticky top-3 z-50 wrap"
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      <div
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') setHover(true);
        }}
        onPointerLeave={() => setHover(false)}
        className={`transition-[background-color,border-color,box-shadow] duration-300 ease-out focus-within:border-(--line) focus-within:bg-(--surface) flex items-center justify-between gap-3 rounded-(--radius-panel) border px-4 py-2.5 ${solid || hover || open || mobile ? 'border-(--line) bg-(--surface) shadow-(--shadow-neo)' : 'border-transparent'}`}
      >
        <Logo />
        <nav aria-label="Main" className="hidden items-center gap-1 text-sm font-medium lg:flex">
          {menus.map((m) => (
            <div key={m.label} className="relative">
              <button
                type="button"
                aria-expanded={open === m.label}
                onClick={() => setOpen(open === m.label ? null : m.label)}
                className="min-h-11 px-3"
              >
                {m.label} <span aria-hidden>▾</span>
              </button>
              {open === m.label && (
                <ul
                  className={`rise panel absolute top-full left-0 mt-3 grid gap-1 p-2! shadow-(--shadow-neo) ${m.links.length > 6 ? 'w-[30rem] grid-cols-2' : 'w-56'}`}
                >
                  {list(m.links)}
                </ul>
              )}
            </div>
          ))}
          <Link href="/pricing" className="px-3">
            Pricing
          </Link>
        </nav>
        <div className="flex items-center gap-2 text-sm">
          <ThemeToggle />
          <a href="/login" className="hidden px-3 py-2 sm:block">
            Sign in
          </a>
          <a href="/signup" className="btn btn-primary max-sm:px-3!">
            Get started
          </a>
          <button
            type="button"
            className="min-h-11 px-2 font-bold lg:hidden"
            aria-expanded={mobile}
            aria-controls="mobile-menu"
            onClick={() => setMobile(!mobile)}
          >
            {mobile ? 'Close' : 'Menu'}
          </button>
        </div>
      </div>
      {mobile && (
        <nav
          id="mobile-menu"
          aria-label="Mobile"
          className="panel mt-2 max-h-[75dvh] overflow-y-auto lg:hidden"
        >
          {menus.map((m) => (
            <details key={m.label} className="border-b border-(--line)">
              <summary className="cursor-pointer py-3 font-bold">{m.label}</summary>
              <ul className="pb-2">{list(m.links)}</ul>
            </details>
          ))}
          <ul className="pt-2">
            {list(
              [
                ['Pricing', '/pricing'],
                ['Sign in', '/login'],
              ].map((l) => l as [string, string]),
            )}
          </ul>
        </nav>
      )}
    </header>
  );
}
