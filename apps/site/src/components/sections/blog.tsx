'use client';

import Link from 'next/link';
import { useState } from 'react';
import { posts } from '@/content/library';
import { postInfo } from '@/content/meta';
import { postMeta } from '@/content/post-meta';
import { Chips } from './studio';

type Slug = keyof typeof posts;
const slugs = Object.keys(posts) as Slug[];
const minutes = (slug: Slug) =>
  Math.max(1, Math.round(posts[slug].sections.flat().join(' ').split(/\s+/).length / 200));

export function Cover({ slug, className = '' }: { slug: string; className?: string }) {
  return (
    <div aria-hidden className={`cover cover-${slugs.indexOf(slug as Slug) % 3} ${className}`}>
      <i />
      <i />
    </div>
  );
}

function Card({ slug, big }: { slug: Slug; big?: boolean }) {
  return (
    <Link
      href={`/blog/${slug}`}
      className={`tile panel lift rise grid h-full overflow-hidden p-0! ${big ? 'md:grid-cols-2' : 'grid-rows-[auto_1fr]'}`}
    >
      <Cover slug={slug} className={big ? 'min-h-72' : 'h-44'} />
      <div className={big ? 'self-center p-8 md:p-12' : 'p-6'}>
        <p className="font-mono text-sm text-(--accent)">
          {postInfo[slug]} · {minutes(slug)} min read
        </p>
        <h2 className={`display mt-3 leading-tight ${big ? 'text-4xl md:text-5xl' : 'text-2xl'}`}>
          {posts[slug].title}
        </h2>
        <p className="mt-3 leading-7 opacity-75">{posts[slug].intro}</p>
        <p className="mt-5 font-bold text-(--primary-text)">Read article →</p>
      </div>
    </Link>
  );
}

export function BlogIndex() {
  const [topic, setTopic] = useState('All');
  const shown = slugs.filter((s) => topic === 'All' || postInfo[s] === topic);
  const [first, ...rest] = shown;
  return (
    <div className="wrap pt-(--space-section)">
      <Chips
        options={['All', ...new Set(slugs.map((s) => postInfo[s]!))]}
        value={topic}
        onPick={setTopic}
      />
      {first && <Card key={first} slug={first} big />}
      <ul className="mt-6 grid gap-6 md:grid-cols-2">
        {rest.map((s) => (
          <li key={s}>
            <Card slug={s} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function BlogPost({ slug }: { slug: Slug }) {
  const post = posts[slug];
  const [copied, setCopied] = useState(false);
  const extra = postMeta[slug];
  const others = slugs.filter((s) => s !== slug);
  const chosen = others.filter((s) => extra?.related?.includes(s));
  const next = [...chosen, ...others.filter((s) => !chosen.includes(s))].slice(0, 3);
  return (
    <main id="main" className="wrap">
      <div aria-hidden className="progress" />
      <article className="mx-auto max-w-3xl pt-14">
        <Link href="/blog" className="font-bold hover:text-(--primary-text)">
          ← All articles
        </Link>
        <p className="mt-8 font-mono text-sm text-(--accent)">
          {postInfo[slug]} · {minutes(slug)} min read
        </p>
        <h1 className="display rise mt-3 text-[clamp(2.4rem,6vw,4.25rem)] leading-none text-balance">
          {post.title}
        </h1>
        <p className="rise mt-5 text-xl leading-9 opacity-80">{post.intro}</p>
        {extra?.published && (
          <p className="mt-3 text-sm opacity-70">
            {extra.author && `By ${extra.author}. `}
            {extra.reviewer && `Reviewed by ${extra.reviewer}. `}
            Published <time dateTime={extra.published}>{extra.published}</time>
            {extra.updated && (
              <>
                , updated <time dateTime={extra.updated}>{extra.updated}</time>
              </>
            )}
          </p>
        )}
        <Cover slug={slug} className="mt-8 h-64 rounded-2xl md:h-80" />
        <div className="prose-blog mt-10">
          {post.sections.map(([heading, text]) => (
            <section key={heading}>
              <h2 className="display mt-12 text-3xl">{heading}</h2>
              {text.split('\n').map((t) => (
                <p key={t} className="mt-5 text-lg leading-9 opacity-85">
                  {t}
                </p>
              ))}
            </section>
          ))}
        </div>
        <button
          type="button"
          className="btn mt-12 cursor-pointer"
          onClick={() =>
            navigator.clipboard.writeText(location.href).then(
              () => setCopied(true),
              () => {},
            )
          }
        >
          {copied ? 'Link copied ✓' : 'Copy article link'}
        </button>
      </article>
      <h2 className="display mt-20 mb-6 text-3xl">Keep reading</h2>
      <ul className="grid gap-6 md:grid-cols-3">
        {next.map((s) => (
          <li key={s}>
            <Card slug={s} />
          </li>
        ))}
      </ul>
    </main>
  );
}
