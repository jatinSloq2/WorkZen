import {
  issueKey,
  summarizeNotification,
  type NotificationData,
  type NotificationDto,
  type NotificationKind,
} from '@work/shared';
import type { NotificationRow } from './notifications.repository';

/** The path inside the web app that a notification opens. */
export function hrefFor(
  slug: string,
  row: Pick<NotificationRow, 'kind' | 'issue'> & { data?: unknown },
): string {
  if (row.kind === 'chat') {
    const id = (row.data as NotificationData | null | undefined)?.conversationId;
    return id ? `/w/${slug}/chat/${id}` : `/w/${slug}/chat`;
  }
  if (row.issue) return `/w/${slug}/issues/${issueKey(row.issue.project.key, row.issue.number)}`;
  if (row.kind === 'time_off_requested' || row.kind === 'time_off_decided') {
    return `/w/${slug}/time-off`;
  }
  if (row.kind === 'data_export') return `/w/${slug}/settings/data-export`;
  if (row.kind === 'recurring') return `/w/${slug}/recurring`;
  return `/w/${slug}`;
}

/**
 * The shape the inbox, a push and an email all use. The words about an issue (key, title, project
 * name) are read from the issue itself when this is built, never stored in the notification, and
 * this is only called for rows the access check has already let through.
 */
export function toDto(slug: string, row: NotificationRow): NotificationDto {
  const actorName = row.actor?.user.name ?? null;
  return {
    id: row.id,
    kind: row.kind as NotificationKind,
    summary: summarizeNotification(
      row.kind as NotificationKind,
      (row.data ?? null) as NotificationData | null,
      actorName,
    ),
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    actor: row.actor ? { id: row.actor.id, name: row.actor.user.name } : null,
    issue: row.issue
      ? {
          key: issueKey(row.issue.project.key, row.issue.number),
          title: row.issue.title,
          projectName: row.issue.project.name,
        }
      : null,
    href: hrefFor(slug, row),
  };
}
