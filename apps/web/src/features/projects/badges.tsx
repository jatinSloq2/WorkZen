import {
  PROJECT_PRIORITY_LABELS,
  PROJECT_STATUS_LABELS,
  PROJECT_VISIBILITY_LABELS,
  type ProjectPriority,
  type ProjectStatus,
  type ProjectVisibility,
} from '@work/shared';
import { Globe, Lock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

const statusTone = {
  planning: 'info',
  active: 'success',
  on_hold: 'warning',
  completed: 'neutral',
} as const;

const priorityTone = { low: 'neutral', medium: 'info', high: 'warning', urgent: 'danger' } as const;

/** Every badge carries its words, so meaning never depends on colour alone. */
export const StatusBadge = ({ status }: { status: ProjectStatus }) => (
  <Badge tone={statusTone[status]}>{PROJECT_STATUS_LABELS[status]}</Badge>
);

export const PriorityBadge = ({ priority }: { priority: ProjectPriority }) => (
  <Badge tone={priorityTone[priority]}>{PROJECT_PRIORITY_LABELS[priority]} priority</Badge>
);

export const VisibilityBadge = ({ visibility }: { visibility: ProjectVisibility }) => (
  <Badge>
    {visibility === 'private' ? (
      <Lock className="size-3" aria-hidden />
    ) : (
      <Globe className="size-3" aria-hidden />
    )}
    {visibility === 'private' ? 'Private' : 'Public'}
    <span className="sr-only">: {PROJECT_VISIBILITY_LABELS[visibility]}</span>
  </Badge>
);
