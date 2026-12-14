import { ACTIVITY_ACTIONS, ROLE_LABELS, type ActivityDto, type Role } from '@work/shared';

const role = (value: unknown) => ROLE_LABELS[value as Role] ?? String(value);
const str = (value: unknown) => (typeof value === 'string' ? value : '');

/** A readable sentence for an activity entry, without the actor's name. */
export function describeActivity(a: ActivityDto): string {
  const m = (a.metadata ?? {}) as Record<string, unknown> & { to?: { name?: unknown } };
  switch (a.action) {
    case 'organization.created':
      return `created the workspace ${str(m.name)}`;
    case 'organization.updated':
      return `changed workspace settings (${Object.keys(m).join(', ') || 'no details'})`;
    case 'member.invited':
      return `invited ${str(m.email)} as ${role(m.role)}`;
    case 'invitation.resent':
      return `resent the invitation to ${str(m.email)}`;
    case 'invitation.revoked':
      return `revoked the invitation to ${str(m.email)}`;
    case 'invitation.accepted':
      return `joined as ${role(m.role)}`;
    case 'member.role_changed':
      return `changed ${str(m.name)} from ${role(m.from)} to ${role(m.to)}`;
    case 'member.removed':
      return `removed ${str(m.name)} (${role(m.role)})`;
    case 'member.left':
      return 'left the workspace';
    case 'ownership.transferred':
      return `transferred ownership to ${str(m.to?.name)}`;
    default:
      return a.action in ACTIVITY_ACTIONS
        ? ACTIVITY_ACTIONS[a.action as keyof typeof ACTIVITY_ACTIONS].toLowerCase()
        : a.action;
  }
}
