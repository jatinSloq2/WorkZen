import { api, queryString } from '@/lib/api-client';

export type CalendarData = {
  truncated: boolean;
  issues: { id: string; key: string; title: string; date: string; done: boolean }[];
  holidays: { id: string; name: string; date: string }[];
  timeOff: { id: string; start: string; end: string; label: string; mine: boolean }[];
};
export type Scope = 'mine' | 'all';
export type TimelineData = {
  truncated: boolean;
  undated: number;
  issues: {
    id: string;
    key: string;
    title: string;
    start: string;
    end: string;
    done: boolean;
    assignee: string | null;
  }[];
  milestones: { id: string; name: string; date: string; done: boolean }[];
};

export const calendarViewApi = {
  timeline: (orgId: string, projectId: string) =>
    api<TimelineData>(`/organizations/${orgId}/calendar/timeline${queryString({ projectId })}`),
  month: (
    orgId: string,
    params: { from: string; to: string; scope: Scope; projectId?: string },
  ) => api<CalendarData>(`/organizations/${orgId}/calendar${queryString(params)}`),
};
