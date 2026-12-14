import type { TeamSummaryDto } from '@work/shared';
import { Building2, Users } from 'lucide-react';
import Link from 'next/link';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/** A team as a card in the bento grid. The whole card is one link, so it is one tab stop. */
export function TeamCard({ team, href }: { team: TeamSummaryDto; href: string }) {
  return (
    <Link
      href={href}
      className={cn(
        'group flex h-full min-w-0 flex-col gap-4 rounded-card border bg-surface p-5 transition-[transform,box-shadow,border-color] duration-[120ms]',
        'hover:-translate-x-px hover:-translate-y-px hover:border-border-strong hover:shadow-neo-sm',
        team.isMember ? 'border-primary/70' : 'border-border',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h3 className="truncate text-base font-semibold">{team.name}</h3>
          {team.department ? (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Building2 className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{team.department.name}</span>
            </p>
          ) : (
            <p className="text-xs text-subtle">No department</p>
          )}
        </div>
        {team.isMember && <Badge tone="primary">Your team</Badge>}
      </div>

      <p className="line-clamp-2 min-h-[2.5rem] text-[13px] text-muted-foreground">
        {team.description ?? 'No description yet.'}
      </p>

      <div className="mt-auto flex items-center justify-between gap-3 border-t border-divider pt-3">
        {team.leads.length > 0 ? (
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex -space-x-1.5">
              {team.leads.slice(0, 3).map((l) => (
                <Avatar key={l.memberId} name={l.name} size="sm" className="ring-2 ring-surface" />
              ))}
            </div>
            <p className="truncate text-xs text-muted-foreground">
              <span className="sr-only">Led by </span>
              {team.leads.map((l) => l.name).join(', ')}
            </p>
          </div>
        ) : (
          <p className="text-xs text-subtle">No lead yet</p>
        )}
        <p className="flex shrink-0 items-center gap-1.5 text-xs font-semibold tabular-nums">
          <Users className="size-3.5" aria-hidden />
          {team.memberCount}
          <span className="sr-only">{team.memberCount === 1 ? 'member' : 'members'}</span>
        </p>
      </div>
    </Link>
  );
}
