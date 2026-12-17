'use client';

import { SmilePlus } from 'lucide-react';
import { REACTION_EMOJIS, type ReactionSummaryDto } from '@work/shared';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

const label = (r: ReactionSummaryDto) => {
  const who = r.people.join(', ');
  const more = r.count > r.people.length ? ` and ${r.count - r.people.length} more` : '';
  return `${r.emoji} ${r.count}${r.mine ? ', including you' : ''}: ${who}${more}`;
};

/**
 * Reactions as pressable pills, plus a picker for the fixed set. A pill is a toggle: pressing it
 * adds your reaction, or removes it if you already reacted. Without `onToggle` it is read-only.
 */
export function ReactionBar({
  reactions,
  onToggle,
  pending,
  name,
}: {
  reactions: ReactionSummaryDto[];
  onToggle?: (emoji: string, on: boolean) => void;
  pending?: boolean;
  /** What is being reacted to, for screen readers: "this comment". */
  name: string;
}) {
  const mine = new Set(reactions.filter((r) => r.mine).map((r) => r.emoji));
  if (reactions.length === 0 && !onToggle) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Reactions to ${name}`}>
      {reactions.map((r) => (
        <button
          key={r.emoji}
          type="button"
          disabled={!onToggle || pending}
          aria-pressed={r.mine}
          aria-label={label(r)}
          title={label(r)}
          onClick={() => onToggle?.(r.emoji, !r.mine)}
          className={cn(
            'inline-flex h-7 items-center gap-1 rounded-full border px-2 text-xs font-semibold tabular-nums transition-colors',
            r.mine
              ? 'border-primary bg-primary/15 text-foreground'
              : 'border-border bg-surface text-muted-foreground hover:border-border-strong hover:text-foreground',
            'disabled:cursor-default disabled:opacity-80',
          )}
        >
          <span aria-hidden>{r.emoji}</span>
          {r.count}
        </button>
      ))}
      {onToggle && (
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Add a reaction to ${name}`}>
              <SmilePlus className="size-4" aria-hidden />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-2">
            <div role="group" aria-label="Choose a reaction" className="flex gap-1">
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  disabled={pending}
                  aria-pressed={mine.has(emoji)}
                  aria-label={`${mine.has(emoji) ? 'Remove' : 'Add'} ${emoji}`}
                  onClick={() => onToggle(emoji, !mine.has(emoji))}
                  className={cn(
                    'grid size-9 place-items-center rounded-button text-lg hover:bg-hover',
                    mine.has(emoji) && 'bg-primary/15',
                  )}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
