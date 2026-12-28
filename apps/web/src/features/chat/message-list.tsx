'use client';

import type {
  ChatConversationDto,
  ChatMessageDto,
  ChatQuoteDto,
  ChatReceiptsDto,
  ReactionEmoji,
} from '@work/shared';
import { ArrowDown } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { LoadingState } from '@/components/layout/states';
import { Button } from '@/components/ui/button';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { chatFileUrl } from './api';
import { useMounted } from './hooks';
import { MessageBubble, type Bubble } from './message-bubble';
import { dayKey, dayLabel, startsGroup, unreadStart } from './model';
import type { Outgoing } from './store';

const ABOUT: Record<ChatConversationDto['kind'], string> = {
  team: 'Everyone in this team can read and reply here.',
  project: 'People on this project talk here.',
  public: 'A public channel. Anyone in the workspace can join.',
  private: 'A private channel, only for the people added to it.',
  direct: 'Only the two of you can read this.',
};

/** Closer to the end than this counts as being at the end. */
const BOTTOM_PX = 60;
/** How far back opening a conversation will look for the first unread message. */
const UNREAD_PAGES = 10;
/** How far back tapping a quote will look. */
const QUOTE_PAGES = 200;

export type MessageListProps = {
  conversation: ChatConversationDto;
  items: ChatMessageDto[];
  outbox: Outgoing[];
  receipts?: ChatReceiptsDto;
  hasOlder: boolean;
  loadingOlder: boolean;
  olderFailed: boolean;
  loadOlder: () => void;
  /** Loads older pages until `found` is true. Answers whether it is. */
  loadUntil: (found: (items: ChatMessageDto[]) => boolean, pages: number) => Promise<boolean>;
  onReply: (message: ChatMessageDto) => void;
  onInfo: (message: ChatMessageDto) => void;
  /** A message to open at, from a search result. */
  jumpTo?: string | null;
  onReact: (message: ChatMessageDto, emoji: ReactionEmoji, on: boolean) => void;
  onEdit: (message: ChatMessageDto) => void;
  onDelete: (message: ChatMessageDto) => void;
  onRetry: (id: string) => void;
  onDiscard: (id: string) => void;
};

/**
 * The scrolling middle of a conversation. It opens at the newest message, or at the first unread
 * one, keeps the reader's place when older ones arrive and never pulls them down.
 */
export function MessageList({
  conversation: c,
  items,
  outbox,
  receipts,
  hasOlder,
  loadingOlder,
  olderFailed,
  loadOlder,
  loadUntil,
  onReply,
  onReact,
  onEdit,
  onDelete,
  onRetry,
  onDiscard,
  onInfo,
  jumpTo,
}: MessageListProps) {
  const { organization } = useOrg();
  const mounted = useMounted();
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLUListElement>(null);
  const stick = useRef(true);
  const anchor = useRef<{ id: string; offset: number } | null>(null);
  const waiting = useRef(outbox.length);
  const searching = useRef(false);

  // Taken when the conversation opens: marking it read must not move the divider.
  const [unreadAtOpen] = useState(c.unread);
  const [divider, setDivider] = useState<string | null>();
  const [gaveUp, setGaveUp] = useState(false);
  const [placed, setPlaced] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [seen, setSeen] = useState(0);
  const [target, setTarget] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);

  const newest = items.at(-1)?.seq ?? 0;
  const fresh = atBottom ? 0 : items.filter((m) => !m.mine && m.seq > seen).length;
  const known = new Set(items.map((m) => m.id));
  const pending = outbox.filter((o) => !known.has(o.id));

  useEffect(() => {
    if (divider !== undefined) return;
    const start = unreadStart(items, unreadAtOpen);
    if (start.complete || !hasOlder || gaveUp) setDivider(start.id);
    else if (!searching.current) {
      searching.current = true;
      void loadUntil((list) => unreadStart(list, unreadAtOpen).complete, UNREAD_PAGES).finally(
        () => setGaveUp(true),
      );
    }
  }, [divider, items, unreadAtOpen, hasOlder, gaveUp, loadUntil]);

  const node = (id: string) =>
    scroller.current?.querySelector<HTMLElement>(`[data-mid="${id}"]`) ?? null;

  /** How far below the top of the view an element is. */
  const offsetOf = (element: Element) =>
    element.getBoundingClientRect().top - scroller.current!.getBoundingClientRect().top;

  /** The first message on screen, to come back to when the content above it changes. */
  function remember() {
    const el = scroller.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    for (const row of el.querySelectorAll<HTMLElement>('[data-mid]')) {
      const box = row.getBoundingClientRect();
      if (box.bottom > top) {
        anchor.current = { id: row.dataset.mid!, offset: box.top - top };
        return;
      }
    }
  }

  function measure() {
    const el = scroller.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM_PX;
    setAtBottom(stick.current);
    if (stick.current) setSeen(newest);
    remember();
  }

  const toBottom = () => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  // The first position.
  useLayoutEffect(() => {
    if (placed || divider === undefined) return;
    const el = scroller.current;
    if (!el) return;
    const mark = el.querySelector('[data-unread]');
    if (mark) el.scrollTop += offsetOf(mark) - 8;
    else toBottom();
    setSeen(newest);
    measure();
    setPlaced(true);
  });

  // Afterwards: follow the end if the reader is there, or else hold their place.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !placed) return;
    // Something was just sent from here.
    if (outbox.length > waiting.current) stick.current = true;
    waiting.current = outbox.length;
    if (stick.current) {
      toBottom();
      setSeen(newest);
      setAtBottom(true);
    } else if (anchor.current) {
      const row = node(anchor.current.id);
      if (row) el.scrollTop += offsetOf(row) - anchor.current.offset;
    }
    remember();
    // Runs when the content changes. The helpers only read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, outbox, loadingOlder, placed]);

  // The keyboard, the message box growing or a late font: stay at the end.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !content.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    observer.observe(content.current);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!target) return;
    const el = scroller.current;
    const row = node(target);
    if (!el || !row) return;
    stick.current = false;
    el.scrollTop += offsetOf(row) - el.clientHeight / 3;
    measure();
    setHighlight(target);
    setTarget(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, items]);

  useEffect(() => {
    if (!highlight) return;
    const timer = setTimeout(() => setHighlight(null), 1_800);
    return () => clearTimeout(timer);
  }, [highlight]);

  async function jump(quote: ChatQuoteDto) {
    const found = await loadUntil((list) => list.some((m) => m.id === quote.id), QUOTE_PAGES);
    if (found) setTarget(quote.id);
    else toast.error('Could not load that message');
  }

  const jumped = useRef<string | null>(null);
  useEffect(() => {
    if (!placed || !jumpTo || jumped.current === jumpTo) return;
    jumped.current = jumpTo;
    void jump({ id: jumpTo } as ChatQuoteDto);
  });

  const isGroup = c.kind !== 'direct';
  const day = (iso: string) => (
    <li className="mt-3 flex justify-center">
      <span className="rounded-full border border-border bg-elevated px-3 py-0.5 text-xs text-muted-foreground">
        {mounted ? dayLabel(iso) : ' '}
      </span>
    </li>
  );

  const sent = items.map((m, i) => {
    const previous = items[i - 1];
    const newDay = !previous || dayKey(previous.createdAt, mounted) !== dayKey(m.createdAt, mounted);
    const unreadHere = m.id === divider;
    const bubble: Bubble = {
      ...m,
      edited: m.editedAt !== null,
      status: !m.mine
        ? null
        : m.seq <= (receipts?.readSeq ?? 0)
          ? 'read'
          : m.seq <= (receipts?.deliveredSeq ?? 0)
            ? 'delivered'
            : 'sent',
    };
    return (
      <Fragment key={m.id}>
        {newDay && day(m.createdAt)}
        {unreadHere && (
          <li data-unread className="mt-3 flex items-center gap-3 px-3 text-xs font-semibold">
            <span className="h-px flex-1 bg-primary" />
            Unread messages
            <span className="h-px flex-1 bg-primary" />
          </li>
        )}
        <MessageBubble
          bubble={bubble}
          isGroup={isGroup}
          first={unreadHere || startsGroup(previous, m, mounted)}
          time={mounted}
          highlighted={highlight === m.id}
          onReply={c.canPost && !m.deleted ? () => onReply(m) : undefined}
          onEdit={c.canPost ? () => onEdit(m) : undefined}
          onDelete={c.canPost ? () => onDelete(m) : undefined}
          onJump={(q) => void jump(q)}
          onReact={
            c.canPost && !m.deleted ? (emoji, on) => onReact(m, emoji, on) : undefined
          }
          fileUrl={m.file ? chatFileUrl(organization.id, c.id, m.id) : undefined}
          onInfo={isGroup && m.mine && !m.deleted ? () => onInfo(m) : undefined}
          cardHref={(key) => workspacePath(organization.slug, `/issues/${key}`)}
        />
      </Fragment>
    );
  });

  const unsent = pending.map((o, i) => {
    const before = i > 0 ? pending[i - 1]!.createdAt : items.at(-1)?.createdAt;
    const newDay = !before || dayKey(before, mounted) !== dayKey(o.createdAt, mounted);
    return (
      <Fragment key={o.id}>
        {newDay && day(o.createdAt)}
        <MessageBubble
          bubble={{
            id: o.id,
            mine: true,
            authorName: null,
            authorLeft: false,
            body: o.body,
            createdAt: o.createdAt,
            edited: false,
            deleted: false,
            replyTo: o.replyTo,
            status: o.error ? 'failed' : 'sending',
            error: o.error,
            editableUntil: null,
          }}
          isGroup={isGroup}
          first={newDay || (i === 0 && items.at(-1)?.authorId !== organization.memberId)}
          time={mounted}
          highlighted={false}
          onRetry={() => onRetry(o.id)}
          onDiscard={() => onDiscard(o.id)}
          onJump={(q) => void jump(q)}
        />
      </Fragment>
    );
  });

  return (
    <div className="relative min-h-0 flex-1">
      {!placed && <LoadingState label="Loading messages" className="absolute inset-0" />}
      <div
        ref={scroller}
        role="log"
        aria-label="Messages"
        tabIndex={0}
        onScroll={() => {
          if (!placed) return;
          measure();
          const el = scroller.current!;
          if (el.scrollTop < 200 && hasOlder && !loadingOlder && !olderFailed) loadOlder();
        }}
        className={`h-full overflow-y-auto overflow-x-hidden overscroll-contain pb-3 [overflow-anchor:none] ${
          placed ? '' : 'invisible'
        }`}
      >
        {/* Short conversations sit at the bottom, next to the message box. */}
        <ul ref={content} className="mx-auto flex min-h-full w-full max-w-4xl flex-col justify-end">
          {hasOlder && (
            <li className="flex h-12 items-center justify-center">
              <Button variant="ghost" size="sm" loading={loadingOlder} onClick={loadOlder}>
                Show older messages
              </Button>
            </li>
          )}
          {!hasOlder && (
            <li className="px-4 pt-6 text-center text-xs text-subtle">
              {ABOUT[c.kind]}
              {items.length === 0 && pending.length === 0 && (
                <span className="mt-1 block">
                  {c.canPost ? 'No messages yet. Write the first one.' : 'No messages yet.'}
                </span>
              )}
            </li>
          )}
          {sent}
          {unsent}
        </ul>
      </div>
      {fresh > 0 && (
        <Button
          size="sm"
          className="absolute bottom-3 right-4"
          onClick={() => {
            stick.current = true;
            toBottom();
            measure();
          }}
        >
          <ArrowDown className="size-4" aria-hidden />
          {fresh === 1 ? '1 new message' : `${fresh} new messages`}
        </Button>
      )}
    </div>
  );
}
