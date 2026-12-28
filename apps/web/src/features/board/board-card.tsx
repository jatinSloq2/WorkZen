'use client';

import type { IssueStatusDto } from '@work/shared';
import { CalendarClock, GitPullRequest, MoreHorizontal } from 'lucide-react';
import Link from 'next/link';
import { Checkbox } from '@/components/ui/checkbox';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { BlockedBadge, IssuePriority, LabelChip, TypeIcon } from '@/features/issues/badges';
import { formatDateOnly } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Card } from './board-model';

/**
 * One issue on the board. The card itself is the keyboard target (arrow keys, Enter, S, A, X);
 * the checkbox and the Move menu are the way in for mouse, touch and screen readers, since
 * dragging needs a pointer.
 */
export function BoardCard({
  card,
  href,
  pull,
  statuses,
  tabbable,
  canMove,
  canSelect,
  selected,
  selectionActive,
  dragging,
  onToggleSelect,
  onDragStart,
  onDragEnd,
  onMove,
  onFocus,
}: {
  card: Card;
  href: string;
  /** The issue has a pull request. */
  pull?: 'open' | 'merged';
  statuses: IssueStatusDto[];
  tabbable: boolean;
  canMove: boolean;
  canSelect: boolean;
  selected: boolean;
  selectionActive: boolean;
  dragging: boolean;
  onToggleSelect: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onMove: (status: IssueStatusDto) => void;
  onFocus: () => void;
}) {
  return (
    <article
      data-card-id={card.id}
      tabIndex={tabbable ? 0 : -1}
      draggable={canMove}
      aria-label={`${card.key} ${card.title}. ${card.status.name}. ${card.priority} priority${card.overdue ? '. Overdue' : ''}${card.blocked ? '. Blocked: it cannot move forward until its blocker is resolved' : ''}`}
      onFocus={onFocus}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', card.id);
        e.dataTransfer.effectAllowed = 'move';
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className={cn(
        'group relative space-y-2 rounded-card border border-border bg-surface p-3 text-[13px] outline-none transition-colors',
        'hover:border-border-strong focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring',
        canMove && 'cursor-grab active:cursor-grabbing',
        selected && 'border-primary bg-hover',
        dragging && 'opacity-40',
      )}
    >
      <div className="flex items-center gap-2">
        {canSelect && (
          <Checkbox
                        tabIndex={-1}
            aria-label={`Select ${card.key}`}
            checked={selected}
            onCheckedChange={onToggleSelect}
            className={cn(
              !selected && !selectionActive && 'opacity-0 focus:opacity-100 group-hover:opacity-100',
            )}
          />
        )}
        <TypeIcon type={card.type} />
        <span className="font-mono text-xs font-semibold text-muted-foreground">{card.key}</span>
        {card.epic && (
          <Badge tone="accent" className="max-w-[7rem] truncate" title={card.epic.title}>
            {card.epic.key}
          </Badge>
        )}
        {card.blocked && <BlockedBadge />}
        {pull && (
          <Badge tone={pull === 'open' ? 'success' : 'neutral'}>
            <GitPullRequest className="mr-1 size-3" aria-hidden />
            {pull === 'open' ? 'PR open' : 'PR merged'}
          </Badge>
        )}
        {canMove && (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`Move ${card.key} to another status`}
              tabIndex={-1}
              className="ml-auto grid size-7 place-items-center rounded-button text-subtle opacity-0 hover:bg-hover hover:text-foreground focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100"
            >
              <MoreHorizontal className="size-4" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Move to</DropdownMenuLabel>
              {statuses
                .filter((s) => s.id !== card.status.id)
                .map((s) => (
                  <DropdownMenuItem key={s.id} onSelect={() => onMove(s)}>
                    {s.name}
                  </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <Link
        href={href}
        draggable={false}
        tabIndex={-1}
        className="block font-medium leading-snug text-foreground hover:underline"
      >
        {card.title}
      </Link>

      {card.labels.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {card.labels.slice(0, 3).map((l) => (
            <LabelChip key={l.id} label={l} />
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <IssuePriority priority={card.priority} />
        {card.dueDate && (
          <span
            className={cn('flex items-center gap-1', card.overdue && 'font-semibold text-danger')}
          >
            <CalendarClock className="size-3.5" aria-hidden />
            {formatDateOnly(card.dueDate)}
            {card.overdue && <span>Overdue</span>}
          </span>
        )}
        {card.subtaskCount > 0 && (
          <span className="tabular-nums">
            {card.subtasksDone}/{card.subtaskCount}
          </span>
        )}
        {card.assignee && (
          <Avatar name={card.assignee.name} size="sm" className="ml-auto" />
        )}
      </div>
    </article>
  );
}
