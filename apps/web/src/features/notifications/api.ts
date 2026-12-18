import type {
  NotificationListQuery,
  NotificationPageDto,
  NotificationPreferencesDto,
  UnsubscribeResultDto,
  UpdateNotificationPreferencesInput,
} from '@work/shared';
import { api, queryString } from '@/lib/api-client';

const base = (orgId: string) => `/organizations/${orgId}/notifications`;

export const notificationsKey = (orgId: string) => ['notifications', orgId] as const;
export const unreadKey = (orgId: string) => ['notifications', orgId, 'unread'] as const;
export const preferencesKey = (orgId: string) => ['notifications', orgId, 'preferences'] as const;

export const notificationsApi = {
  list: (orgId: string, query: Partial<NotificationListQuery>) =>
    api<NotificationPageDto>(`${base(orgId)}${queryString(query)}`),
  unread: (orgId: string) => api<{ unread: number }>(`${base(orgId)}/unread-count`),
  markRead: (orgId: string, id: string) =>
    api<{ unread: number }>(`${base(orgId)}/${id}/read`, { method: 'POST' }),
  markAllRead: (orgId: string) => api<{ unread: number }>(`${base(orgId)}/read-all`, { method: 'POST' }),
  preferences: (orgId: string) =>
    api<{ preferences: NotificationPreferencesDto }>(`${base(orgId)}/preferences`).then(
      (r) => r.preferences,
    ),
  updatePreferences: (orgId: string, body: UpdateNotificationPreferencesInput) =>
    api<{ preferences: NotificationPreferencesDto }>(`${base(orgId)}/preferences`, {
      method: 'PUT',
      body,
    }).then((r) => r.preferences),
  /** Public: the token in the email link is the credential. */
  unsubscribe: (token: string) =>
    api<{ result: UnsubscribeResultDto }>('/notifications/unsubscribe', {
      method: 'POST',
      body: { token },
    }).then((r) => r.result),
};
