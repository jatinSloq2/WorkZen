import {
  ISSUE_PRIORITY_LABELS,
  type IssuePriority,
  type IssueStatusDto,
  type IssueTypeDto,
  type LabelDto,
  type StatusCategory,
} from '@work/shared';
import {
  Ban,
  Bug,
  CheckSquare,
  ChevronsUp,
  Equal,
  ChevronDown,
  Flame,
  Layers,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';

const categoryTone: Record<StatusCategory, 'neutral' | 'info' | 'primary' | 'warning' | 'success'> =
  {
    backlog: 'neutral',
    todo: 'info',
    in_progress: 'primary',
    in_review: 'warning',
    testing: 'warning',
    done: 'success',
  };

/** The status name in words, coloured by what the status means. */
export const IssueStatusBadge = ({ status }: { status: IssueStatusDto }) => (
  <Badge tone={categoryTone[status.category]}>{status.name}</Badge>
);

const typeIcons = {
  task: CheckSquare,
  bug: Bug,
  feature: Sparkles,
  improvement: TrendingUp,
  epic: Layers,
} as const;

export function TypeIcon({ type, className }: { type: IssueTypeDto; className?: string }) {
  const Icon = typeIcons[type.icon as keyof typeof typeIcons] ?? CheckSquare;
  return <Icon className={className ?? 'size-4 text-muted-foreground'} aria-label={type.name} />;
}

const priorityIcon = { low: ChevronDown, medium: Equal, high: ChevronsUp, urgent: Flame } as const;
const priorityColor = {
  low: 'text-subtle',
  medium: 'text-info',
  high: 'text-warning',
  urgent: 'text-danger',
} as const;

/** An icon plus the word, so priority never depends on colour alone. */
export function IssuePriority({
  priority,
  showLabel = true,
}: {
  priority: IssuePriority;
  showLabel?: boolean;
}) {
  const Icon = priorityIcon[priority];
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px]">
      <Icon className={`size-4 ${priorityColor[priority]}`} aria-hidden />
      <span className={showLabel ? undefined : 'sr-only'}>{ISSUE_PRIORITY_LABELS[priority]}</span>
    </span>
  );
}

export const LabelChip = ({ label }: { label: LabelDto }) => (
  <span className="inline-flex items-center gap-1.5 rounded-button border border-border px-2 py-0.5 text-[11px] font-semibold">
    <span
      className="size-2 shrink-0 rounded-full border border-border-strong"
      style={{ backgroundColor: label.color }}
      aria-hidden
    />
    {label.name}
  </span>
);

/**
 * Shown on a card and a list row while the issue has an open blocker. It says "Blocked" in words
 * and carries an icon, so it never depends on colour. The title says what it means.
 */
export const BlockedBadge = ({ className }: { className?: string }) => (
  <Badge
    tone="danger"
    className={className}
    title="Held up by an open blocker. It cannot move forward until the blocker is resolved."
  >
    <Ban className="mr-1 size-3" aria-hidden />
    Blocked
  </Badge>
);
