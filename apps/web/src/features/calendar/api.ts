import { api, queryString } from '@/lib/api-client';

export type CalendarData = {
  truncated: boolean;
  issues: { id: string; key: string; title: string; date: string; done: boolean }[];
  holidays: { id: string; name: string; date: string }[];
  timeOff: { id: string; start: string; end: string; label: string; mine: boolean }[];
};
export type Scope = 'mine' | 'all';

export const calendarViewApi = {
  month: (
    orgId: string,
    params: { from: string; to: string; scope: Scope; projectId?: string },
  ) => api<CalendarData>(`/organizations/${orgId}/calendar${queryString(params)}`),
};
