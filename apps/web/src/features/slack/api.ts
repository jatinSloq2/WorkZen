import { api } from '@/lib/api-client';

export const SLACK_EVENTS = [
  { id: 'blocker_raised', label: 'A blocker is raised' },
  { id: 'review_requested', label: 'A review is requested' },
  { id: 'review_decided', label: 'A review is decided' },
  { id: 'done', label: 'Work is done' },
  { id: 'assigned', label: 'Someone is assigned' },
] as const;
export type SlackEvent = (typeof SLACK_EVENTS)[number]['id'];

export type ProjectChannel = {
  active: boolean;
  canManage: boolean;
  isPrivate: boolean;
  link: {
    channelId: string;
    channelName: string;
    events: SlackEvent[];
    problem: string | null;
  } | null;
  channels: { id: string; name: string; isPrivate: boolean }[];
};

const base = (orgId: string) => `/organizations/${orgId}/slack`;
export const slackKey = (orgId: string, ...rest: string[]) => ['slack', orgId, ...rest] as const;

export const slackApi = {
  status: (orgId: string) => api<{ configured: boolean; team: string | null }>(base(orgId)),
  installUrl: (orgId: string) => api<{ url: string }>(`${base(orgId)}/install-url`),
  connect: (orgId: string, body: { code: string; state: string }) =>
    api(`${base(orgId)}/installation`, { method: 'POST', body }),
  project: (orgId: string, projectId: string) =>
    api<ProjectChannel>(`${base(orgId)}/projects/${projectId}`),
  save: (orgId: string, projectId: string, body: { channelId: string; events: SlackEvent[] }) =>
    api<ProjectChannel>(`${base(orgId)}/projects/${projectId}`, { method: 'PUT', body }),
  remove: (orgId: string, projectId: string) =>
    api<ProjectChannel>(`${base(orgId)}/projects/${projectId}`, { method: 'DELETE' }),
};
