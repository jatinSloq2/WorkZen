'use client';

import {
  REACTION_EMOJIS,
  type ChatCardDto,
  type ChatFileDto,
  type ChatQuoteDto,
  type ReactionEmoji,
  type ReactionSummaryDto,
  type RichDoc,
} from '@work/shared';
import { Check, CheckCheck, ChevronDown, Clock, Copy, FileText, Pencil, Reply, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type TouchEvent } from 'react';
import { toast } from 'sonner';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ReactionBar } from '@/features/collaboration/reactions-bar';
import { RichTextView } from '@/features/collaboration/rich-text-view';
import { cn } from '@/lib/utils';
import { docToText, linkifyDoc, timeOf } from './model';

/** Chat messages hold no images. */
const noImage = () => '';

const LONG_PRESS_MS = 450;
const SWIPE_TO_REPLY_PX = 56;

export type Bubble = {
  id: string;
  mine: boolean;
  authorName: string | null;
  authorLeft: boolean;
  /** Null once deleted. */
  body: RichDoc | null;
  createdAt: string;
  edited: boolean;
  deleted: boolean;
  replyTo: ChatQuoteDto | null;
  /** Only on your own messages. */
  status: 'sending' | 'sent' | 'delivered' | 'read' | 'failed' | null;
  error?: string | null;
  editableUntil: string | null;
  reactions?: ReactionSummaryDto[];
  file?: ChatFileDto | null;
  cards?: ChatCardDto[];
};

export type BubbleActions = {
  /** Absent when the person may not write here. */
  onReply?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onRetry?: () => void;
  onDiscard?: () => void;
  onJump: (quote: ChatQuoteDto) => void;
  /** Absent when the person may not write here. */
  onReact?: (emoji: ReactionEmoji, on: boolean) => void;
  /** Where this message's file loads from. */
  fileUrl?: string;
  cardHref?: (key: string) => string;
  /** Who has read it. For your own messages in a group. */
  onInfo?: () => void;
};

function Quote({ quote, onJump }: { quote: ChatQuoteDto; onJump: () => void }) {
  return (
    <button
      type="button"
      onClick={onJump}
      className="mb-1 block w-full min-w-40 rounded-input border-l-4 border-primary bg-background/60 px-2 py-1 text-left"
    >
      <span className="block truncate text-xs font-semibold">
        {quote.mine ? 'You' : (quote.authorName ?? 'Former member')}
      </span>
      <span
        className={cn(
          'line-clamp-2 break-all text-xs text-muted-foreground',
          quote.deleted && 'italic',
        )}
      >
        {quote.deleted ? 'This message was deleted' : quote.text}
      </span>
    </button>
  );
}

function FileBlock({ file, url }: { file: ChatFileDto; url: string }) {
  if (file.isImage) {
    return (
      <a href={url} target="_blank" rel="noreferrer" className="block">
        {/* A signed redirect to private storage, which the image optimiser cannot fetch. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={file.name} className="h-48 max-w-full rounded-input object-cover" />
      </a>
    );
  }
  return (
    <a href={url} className="flex items-center gap-2 py-1 text-sm hover:underline">
      <FileText className="size-5 shrink-0" aria-hidden />
      <span className="min-w-0 break-all">
        {file.name}
        <span className="block text-xs text-subtle">{Math.ceil(file.size / 1024)} KB</span>
      </span>
    </a>
  );
}

const TICKS = {
  sending: { icon: Clock, label: 'Sending', className: '' },
  sent: { icon: Check, label: 'Sent', className: '' },
  delivered: { icon: CheckCheck, label: 'Delivered', className: '' },
  read: { icon: CheckCheck, label: 'Read', className: 'text-link' },
};

/** One tick for sent, two for delivered, two coloured once read. */
function Ticks({ status }: { status: keyof typeof TICKS }) {
  const { icon: Icon, label, className } = TICKS[status];
  return (
    <span title={label} className={cn('inline-flex items-center', className)}>
      <Icon className="size-3.5" aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
}

/**
 * One message. A menu opens from the corner on a desktop and by a long press on a phone, where a
 * swipe to the right also replies.
 */
export function MessageBubble({
  bubble: m,
  isGroup,
  first,
  time,
  highlighted,
  onReply,
  onEdit,
  onDelete,
  onRetry,
  onDiscard,
  onJump,
  onReact,
  fileUrl,
  cardHref,
  onInfo,
}: BubbleActions & {
  bubble: Bubble;
  isGroup: boolean;
  /** First of a run from one person. */
  first: boolean;
  /** False until the reader's time zone is known. */
  time: boolean;
  highlighted: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const [swipe, setSwipe] = useState(0);
  const touch = useRef<{ x: number; y: number; long: boolean; swipe: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The chosen action moves the focus to the message box itself. */
  const keepFocus = useRef(false);
  const doc = useMemo(() => (m.body ? linkifyDoc(m.body) : null), [m.body]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const hasMenu = !m.deleted && m.status !== 'sending' && m.status !== 'failed';
  const name = m.authorName ?? 'Former member';
  const changeable = m.editableUntil !== null && Date.parse(m.editableUntil) > Date.now();

  function start(e: TouchEvent) {
    const point = e.touches[0];
    if (!hasMenu || !point || e.touches.length > 1) return;
    touch.current = { x: point.clientX, y: point.clientY, long: false, swipe: 0 };
    timer.current = setTimeout(() => {
      if (!touch.current) return;
      touch.current.long = true;
      setMenu(true);
    }, LONG_PRESS_MS);
  }

  function move(e: TouchEvent) {
    const from = touch.current;
    const point = e.touches[0];
    if (!from || !point) return;
    const dx = point.clientX - from.x;
    const dy = point.clientY - from.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) clearTimeout(timer.current);
    // Code blocks in older messages scroll sideways themselves.
    if (!onReply || from.long || (e.target as HTMLElement).closest('pre')) return;
    from.swipe = dx > 10 && dx > Math.abs(dy) * 1.5 ? Math.min(dx, 72) : 0;
    setSwipe(from.swipe);
  }

  function end(e?: TouchEvent) {
    clearTimeout(timer.current);
    const from = touch.current;
    touch.current = null;
    setSwipe(0);
    if (!from || !e) return;
    // After a long press the lift of the finger must not also open a link.
    if (from.long) e.preventDefault();
    else if (from.swipe >= SWIPE_TO_REPLY_PX) onReply?.();
  }

  const choose = (action: () => void) => () => {
    keepFocus.current = true;
    action();
  };

  return (
    <li
      data-mid={m.id}
      className={cn(
        'flex gap-2 rounded-card px-3 transition-colors duration-500 sm:px-5',
        m.mine && 'justify-end',
        first ? 'mt-3' : 'mt-0.5',
        highlighted && 'bg-primary/20',
      )}
    >
      {isGroup && !m.mine && (
        <div className="w-8 shrink-0">{first && <Avatar name={name} />}</div>
      )}
      <div
        className={cn(
          'flex min-w-0 max-w-[85%] flex-col md:max-w-[70%]',
          m.mine ? 'items-end' : 'items-start',
        )}
      >
        <div
          onTouchStart={start}
          onTouchMove={move}
          onTouchEnd={end}
          onTouchCancel={() => end()}
          onContextMenu={(e) => {
            if (window.matchMedia('(hover: none)').matches) e.preventDefault();
          }}
          style={swipe ? { transform: `translateX(${swipe}px)` } : undefined}
          className={cn(
            'group/msg relative max-w-full rounded-card border px-3 py-1.5',
            m.mine
              ? 'border-primary/40 bg-[color-mix(in_srgb,var(--primary)_18%,var(--surface))]'
              : 'border-border bg-surface',
            '[@media(hover:none)]:select-none [@media(hover:none)]:[-webkit-touch-callout:none]',
          )}
        >
          {isGroup && !m.mine && first && (
            <p className="flex items-center gap-2 text-xs font-bold">
              <span className="truncate">{name}</span>
              {m.authorLeft && <Badge>Left</Badge>}
            </p>
          )}
          {m.replyTo && <Quote quote={m.replyTo} onJump={() => onJump(m.replyTo!)} />}
          {m.deleted || !doc ? (
            <p className="text-sm italic text-subtle">This message was deleted</p>
          ) : m.file ? (
            <FileBlock file={m.file} url={fileUrl ?? ''} />
          ) : (
            <RichTextView
              doc={doc}
              imageUrl={noImage}
              className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere] [&_p:empty]:h-5 [&_p]:my-0"
            />
          )}
          {cardHref &&
            m.cards?.map((card) => (
              <Link
                key={card.key}
                href={cardHref(card.key)}
                className="mt-1 block rounded-input border border-border bg-background/60 px-2 py-1 hover:border-border-strong"
              >
                <span className="flex items-center gap-2 text-xs">
                  <code className="font-mono font-semibold">{card.key}</code>
                  <Badge>{card.status}</Badge>
                </span>
                <span className="line-clamp-2 text-[13px]">{card.title}</span>
              </Link>
            ))}
          <p className="flex justify-end gap-1.5 text-[11px] leading-4 text-subtle">
            {m.edited && !m.deleted && <span>edited</span>}
            <time dateTime={m.createdAt}>{time ? timeOf(m.createdAt) : ''}</time>
            {!m.deleted && m.status && m.status !== 'failed' && <Ticks status={m.status} />}
          </p>

          {hasMenu && (
            <DropdownMenu open={menu} onOpenChange={setMenu} modal={false}>
              <DropdownMenuTrigger
                aria-label="Message actions"
                className={cn(
                  'absolute right-1 top-1 grid size-6 place-items-center rounded-button bg-elevated text-muted-foreground opacity-0',
                  'focus-visible:opacity-100 group-hover/msg:opacity-100 data-[state=open]:opacity-100',
                  '[@media(hover:none)]:pointer-events-none [@media(hover:none)]:group-hover/msg:opacity-0 [@media(hover:none)]:data-[state=open]:opacity-0',
                )}
              >
                <ChevronDown className="size-4" aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align={m.mine ? 'end' : 'start'}
                onCloseAutoFocus={(e) => {
                  if (keepFocus.current) e.preventDefault();
                  keepFocus.current = false;
                }}
              >
                {onReact && (
                  <div className="flex gap-0.5 p-0.5">
                    {REACTION_EMOJIS.map((emoji) => {
                      const mine = Boolean(m.reactions?.some((r) => r.emoji === emoji && r.mine));
                      return (
                        <DropdownMenuItem
                          key={emoji}
                          aria-label={`${mine ? 'Remove' : 'Add'} ${emoji}`}
                          className={cn('justify-center px-1.5 text-base', mine && 'bg-primary/15')}
                          onSelect={() => onReact(emoji, !mine)}
                        >
                          {emoji}
                        </DropdownMenuItem>
                      );
                    })}
                  </div>
                )}
                {onInfo && (
                  <DropdownMenuItem onSelect={choose(onInfo)}>
                    <CheckCheck className="size-4" aria-hidden /> Read by
                  </DropdownMenuItem>
                )}
                {onReply && (
                  <DropdownMenuItem onSelect={choose(onReply)}>
                    <Reply className="size-4" aria-hidden /> Reply
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onSelect={() => {
                    navigator.clipboard
                      ?.writeText(docToText(m.body))
                      .then(() => toast.success('Copied'))
                      .catch(() => toast.error('Could not copy'));
                  }}
                >
                  <Copy className="size-4" aria-hidden /> Copy
                </DropdownMenuItem>
                {changeable && onEdit && !m.file && (
                  <DropdownMenuItem onSelect={choose(onEdit)}>
                    <Pencil className="size-4" aria-hidden /> Edit
                  </DropdownMenuItem>
                )}
                {changeable && onDelete && (
                  <DropdownMenuItem destructive onSelect={onDelete}>
                    <Trash2 className="size-4" aria-hidden /> Delete
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {!m.deleted && m.reactions && m.reactions.length > 0 && (
          <ReactionBar
            name="this message"
            reactions={m.reactions}
            onToggle={onReact ? (emoji, on) => onReact(emoji as ReactionEmoji, on) : undefined}
          />
        )}

        {m.status === 'failed' && (
          <div role="alert" className="flex flex-wrap items-center justify-end gap-1 text-xs">
            <span className="text-danger">Not sent. {m.error}</span>
            <Button variant="ghost" size="sm" onClick={onRetry}>
              Retry
            </Button>
            <Button variant="ghost" size="sm" onClick={onDiscard}>
              Remove
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}
