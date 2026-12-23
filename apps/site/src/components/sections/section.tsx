import type { ReactNode } from 'react';

export function Section({ eyebrow, title, intro, children, id }: { eyebrow: string; title: string; intro?: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="wrap scroll-mt-24 pt-(--space-section)">
      <div data-reveal className="mb-10 max-w-2xl">
        <p className="mb-3 font-mono text-sm font-semibold text-(--accent)">{eyebrow}</p>
        <h2 className="text-(length:--text-title) leading-tight font-extrabold tracking-tight text-balance">{title}</h2>
        {intro && <p className="mt-4 text-lg opacity-80">{intro}</p>}
      </div>
      {children}
    </section>
  );
}
