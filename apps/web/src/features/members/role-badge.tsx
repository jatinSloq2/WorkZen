import { ROLE_LABELS, type Role } from '@work/shared';
import { Badge } from '@/components/ui/badge';

const tone = {
  owner: 'primary',
  admin: 'accent',
  manager: 'info',
  team_lead: 'info',
  employee: 'neutral',
  viewer: 'neutral',
} as const;

/** The label is always text, so the role never relies on colour. */
export function RoleBadge({ role }: { role: Role }) {
  return <Badge tone={tone[role]}>{ROLE_LABELS[role]}</Badge>;
}
