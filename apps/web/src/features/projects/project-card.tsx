import type { ProjectSummaryDto } from '@work/shared';
import { CalendarClock, Flag, Users } from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { formatDateOnly } from '@/lib/format';
import { cn } from '@/lib/utils';
import { PriorityBadge, StatusBadge, VisibilityBadge } from './badges';

/** A project as a card in the bento grid. The whole card is one link, so it is one tab stop. */
export function ProjectCard({ project, href }: { project: ProjectSummaryDto; href: string }) {
  const { milestoneCount: total, milestonesDone: done } = project;
  return (
    <Link
      href={href}
      className={cn(
        'group flex h-full min-w-0 flex-col gap-4 rounded-card border bg-surface p-5 transition-[transform,box-shadow,border-color] duration-[120ms]',
        'hover:-translate-x-px hover:-translate-y-px hover:border-border-strong hover:shadow-neo-sm',
        project.isMember ? 'border-primary/70' : 'border-border',
        project.archivedAt && 'opacity-75',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="font-mono text-xs font-semibold text-muted-foreground">{project.key}</p>
          <h3 className="truncate text-base font-semibold">{project.name}</h3>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {project.archivedAt ? <Badge>Archived</Badge> : <StatusBadge status={project.status} />}
          {project.isMember && <Badge tone="primary">Yours</Badge>}
        </div>
      </div>

      <p className="line-clamp-2 min-h-[2.5rem] text-[13px] text-muted-foreground">
        {project.description ?? 'No description yet.'}
      </p>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Flag className="size-3.5" aria-hidden /> Milestones
          </span>
          <span className="tabular-nums">{total === 0 ? 'None yet' : `${done} of ${total}`}</span>
        </div>
        <Progress value={done} max={Math.max(total, 1)} label={`${project.name} milestones done`} />
      </div>

      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-divider pt-3 text-xs text-muted-foreground">
        <PriorityBadge priority={project.priority} />
        <VisibilityBadge visibility={project.visibility} />
        {project.targetDate && (
          <span className="flex items-center gap-1.5 tabular-nums">
            <CalendarClock className="size-3.5" aria-hidden /> {formatDateOnly(project.targetDate)}
          </span>
        )}
        <span className="ml-auto flex items-center gap-1.5 tabular-nums">
          <Users className="size-3.5" aria-hidden />
          {project.memberCount + project.teamCount}
          <span className="sr-only">
            people and teams ({project.owner ? `owner ${project.owner.name}` : 'no owner'})
          </span>
        </span>
      </div>
    </Link>
  );
}
