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
    case 'department.created':
      return `created the department ${str(m.name)}`;
    case 'department.updated':
      return `changed the department ${str(m.name)}`;
    case 'department.deleted':
      return `deleted the department ${str(m.name)}`;
    case 'team.created':
      return `created the team ${str(m.name)}`;
    case 'team.updated':
      return `changed the team ${str(m.name)}`;
    case 'team.deleted':
      return `deleted the team ${str(m.name)}`;
    case 'team.member_added':
      return `added ${str(m.name)} to ${str(m.team)}${m.role === 'lead' ? ' as lead' : ''}`;
    case 'team.member_removed':
      return `removed ${str(m.name)} from ${str(m.team)}`;
    case 'team.member_role_changed':
      return `made ${str(m.name)} ${(m.to as unknown) === 'lead' ? 'a lead of' : 'a regular member of'} ${str(m.team)}`;
    case 'profile.updated':
      return `updated the profile of ${str(m.name)}${Array.isArray(m.fields) ? ` (${m.fields.join(', ')})` : ''}`;
    case 'capacity.set':
      return `set ${str(m.name)}’s capacity to ${String(m.hoursPerWeek)} h/week from ${str(m.effectiveFrom)}`;
    case 'capacity.removed':
      return `removed a capacity entry for ${str(m.name)}`;
    case 'project.created':
      return `created the project ${str(m.name)} (${str(m.key)})`;
    case 'project.updated':
      return `changed the project ${str(m.name)}${Array.isArray(m.fields) ? ` (${m.fields.join(', ')})` : ''}`;
    case 'project.archived':
      return `archived the project ${str(m.name)}`;
    case 'project.unarchived':
      return `restored the project ${str(m.name)}`;
    case 'project.member_added':
      return `added ${str(m.name)} to ${str(m.project)}`;
    case 'project.member_removed':
      return `removed ${str(m.name)} from ${str(m.project)}`;
    case 'project.team_added':
      return `added the team ${str(m.team)} to ${str(m.project)}`;
    case 'project.team_removed':
      return `removed the team ${str(m.team)} from ${str(m.project)}`;
    case 'milestone.created':
      return `added the milestone ${str(m.name)} to ${str(m.project)}`;
    case 'milestone.updated':
      return `changed the milestone ${str(m.name)} in ${str(m.project)}`;
    case 'milestone.completed':
      return `completed the milestone ${str(m.name)} in ${str(m.project)}`;
    case 'milestone.reopened':
      return `reopened the milestone ${str(m.name)} in ${str(m.project)}`;
    case 'milestone.deleted':
      return `deleted the milestone ${str(m.name)} from ${str(m.project)}`;
    case 'issue.created':
      return `created ${str(m.key)}: ${str(m.title)}`;
    case 'issue.updated':
      return `changed ${str(m.key)}${Array.isArray(m.fields) ? ` (${m.fields.join(', ')})` : ''}`;
    case 'issue.assigned': {
      const to = (m.to as { name?: unknown } | null)?.name;
      const from = (m.from as { name?: unknown } | null)?.name;
      return to
        ? `assigned ${str(m.key)} to ${str(to)}${from ? ` (was ${str(from)})` : ''}`
        : `unassigned ${str(m.key)}${from ? ` (was ${str(from)})` : ''}`;
    }
    case 'issue.deleted':
      return `deleted ${str(m.key)}: ${str(m.title)}`;
    case 'issue.link_added':
      return `linked ${str(m.key)} to ${str((m.other as { key?: unknown } | null)?.key)}`;
    case 'issue.link_removed':
      return `removed a link from ${str(m.key)}`;
    case 'issue.cloned':
      return `cloned ${str(m.from)} as ${str(m.key)}`;
    case 'issue.moved':
      return `moved ${str(m.from)} to ${str(m.project)} as ${str(m.key)}`;
    case 'issue.merged':
      return `merged ${str(m.key)} into ${str((m.into as { key?: unknown } | null)?.key)}`;
    case 'issue.restored':
      return `restored ${str(m.key)}: ${str(m.title)} from the trash`;
    case 'issue.purged':
      return `permanently deleted ${str(m.key)}: ${str(m.title)} from the trash`;
    case 'label.created':
      return `created the label ${str(m.name)}`;
    case 'label.updated':
      return `changed the label ${str(m.name)}`;
    case 'label.deleted':
      return `deleted the label ${str(m.name)}`;
    case 'security.recovery_code_used':
      return typeof m.remaining === 'number'
        ? `signed in with a recovery code (${m.remaining} left)`
        : 'signed in with a recovery code';
    case 'security.session_revoked':
      return m.device ? `signed out their ${str(m.device)} session` : 'signed out a device';
    case 'security.sessions_revoked':
      return `signed out all their other devices${typeof m.count === 'number' ? ` (${m.count})` : ''}`;
    case 'audit.exported':
      return `exported the activity log${typeof m.rows === 'number' ? ` (${m.rows} entries${m.truncated ? ', cut at the limit' : ''})` : ''}`;
    case 'audit.retention_changed': {
      const days = (v: unknown) => (typeof v === 'number' ? `${v} days` : 'forever');
      return `changed how long the activity log is kept, from ${days(m.from)} to ${days(m.to)}`;
    }
    case 'audit.purged':
      return `deleted ${typeof m.deleted === 'number' ? m.deleted : 'some'} activity entries older than the retention period`;
    default:
      return a.action in ACTIVITY_ACTIONS
        ? ACTIVITY_ACTIONS[a.action as keyof typeof ACTIVITY_ACTIONS].toLowerCase()
        : a.action;
  }
}
