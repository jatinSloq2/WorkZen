import { api } from '@/lib/api-client';

/** The same list as apps/api/src/modules/webhooks/webhooks.schemas.ts. The API checks it again. */
export const WEBHOOK_EVENTS = [
  'issue.created',
  'issue.updated',
  'issue.status_changed',
  'issue.assigned',
  'comment.added',
  'blocker.raised',
  'blocker.resolved',
  'review.requested',
  'review.decided',
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export type WebhookDto = {
  id: string;
  name: string;
  url: string;
  events: WebhookEvent[];
  project: { id: string; key: string; name: string } | null;
  status: 'active' | 'paused' | 'disabled';
  consecutiveFailures: number;
  createdBy: { id: string; name: string } | null;
  createdAt: string;
};

export type DeliveryDto = {
  id: string;
  eventId: string;
  type: string;
  status: 'pending' | 'delivered' | 'failed';
  attempts: number;
  responseStatus: number | null;
  responseBody: string | null;
  error: string | null;
  nextAttemptAt: string | null;
  createdAt: string;
};

export type WebhookBody = { name: string; url: string; events: WebhookEvent[] };

const base = (orgId: string) => `/organizations/${orgId}/webhooks`;

export const webhooksKey = (orgId: string) => ['webhooks', orgId] as const;
export const webhookSettingsKey = (orgId: string) => ['webhook-settings', orgId] as const;
export const deliveriesKey = (orgId: string, id: string) => ['webhook-deliveries', orgId, id] as const;

export const webhooksApi = {
  settings: (orgId: string) => api<{ enabled: boolean }>(`${base(orgId)}/settings`),
  saveSettings: (orgId: string, enabled: boolean) =>
    api<{ enabled: boolean }>(`${base(orgId)}/settings`, { method: 'PUT', body: { enabled } }),
  list: (orgId: string) => api<WebhookDto[]>(base(orgId)),
  create: (orgId: string, body: WebhookBody & { projectId: string | null }) =>
    api<{ webhook: WebhookDto; secret: string }>(base(orgId), { method: 'POST', body }),
  update: (orgId: string, id: string, body: WebhookBody) =>
    api<WebhookDto>(`${base(orgId)}/${id}`, { method: 'PATCH', body }),
  remove: (orgId: string, id: string) => api<unknown>(`${base(orgId)}/${id}`, { method: 'DELETE' }),
  pause: (orgId: string, id: string) =>
    api<WebhookDto>(`${base(orgId)}/${id}/pause`, { method: 'POST' }),
  resume: (orgId: string, id: string) =>
    api<WebhookDto>(`${base(orgId)}/${id}/resume`, { method: 'POST' }),
  test: (orgId: string, id: string) =>
    api<{ eventId: string }>(`${base(orgId)}/${id}/test`, { method: 'POST' }),
  deliveries: (orgId: string, id: string) =>
    api<DeliveryDto[]>(`${base(orgId)}/${id}/deliveries`),
};
