import { api } from '@/lib/api-client';

export type FeedKind = 'my_due' | 'my_time_off' | 'team_time_off' | 'holidays';

export type CalendarOverview = {
  enabled: boolean;
  canSeeTeam: boolean;
  feeds: { kind: FeedKind; createdAt: string; lastUsedAt: string | null }[];
};

const base = (orgId: string) => `/organizations/${orgId}/calendar-feeds`;

export const calendarKey = (orgId: string) => ['calendar-feeds', orgId] as const;

export const calendarApi = {
  overview: (orgId: string) => api<CalendarOverview>(base(orgId)),
  saveSettings: (orgId: string, enabled: boolean) =>
    api<{ enabled: boolean }>(`${base(orgId)}/settings`, { method: 'PUT', body: { enabled } }),
  create: (orgId: string, kind: FeedKind) =>
    api<{ url: string }>(`${base(orgId)}/${kind}`, { method: 'POST' }),
  revoke: (orgId: string, kind: FeedKind) =>
    api<unknown>(`${base(orgId)}/${kind}`, { method: 'DELETE' }),
};
