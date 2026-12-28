'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useOrg } from '@/features/organizations/org-context';
import { chatApi } from './api';
import { listTime } from './model';

/** Messages matching what is typed in the conversation search. */
export function SearchResults({ q, href }: { q: string; href: (id: string) => string }) {
  const { organization } = useOrg();
  const [term, setTerm] = useState(q);
  useEffect(() => {
    const timer = setTimeout(() => setTerm(q), 350);
    return () => clearTimeout(timer);
  }, [q]);
  const query = useQuery({
    queryKey: ['chat-search', organization.id, term],
    queryFn: () => chatApi.search(organization.id, term),
    enabled: term.length >= 2,
  });
  if (term.length < 2) return null;

  return (
    <section aria-label="Messages found" aria-live="polite" className="pb-2">
      <h2 className="px-2.5 pb-1 pt-2 text-xs font-semibold text-subtle">Messages</h2>
      {query.isError && <p className="px-2.5 text-xs text-danger">{query.error.message}</p>}
      {query.data?.length === 0 && (
        <p className="px-2.5 text-xs text-muted-foreground">No message matches.</p>
      )}
      <ul className="space-y-0.5">
        {query.data?.map((hit) => (
          <li key={hit.messageId}>
            <Link
              href={`${href(hit.conversationId)}?m=${hit.messageId}`}
              className="block rounded-card px-2.5 py-1.5 hover:bg-hover"
            >
              <span className="flex justify-between gap-2 text-xs font-semibold">
                <span className="truncate">{hit.title}</span>
                <span className="shrink-0 font-normal text-subtle">{listTime(hit.createdAt)}</span>
              </span>
              <span className="line-clamp-2 break-words text-xs text-muted-foreground">
                {hit.authorName ?? 'Former member'}: {hit.text}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
