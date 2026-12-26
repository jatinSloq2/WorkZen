import { api } from '@/lib/api-client';

export type IntegrationKind = 'slack' | 'github' | 'google' | 'email_in';

export type ConnectionDto = {
  id: string;
  kind: IntegrationKind;
  status: 'active' | 'disabled' | 'error';
  hasSecret: boolean;
  createdBy: { id: string; name: string } | null;
  lastUsedAt: string | null;
  lastError: string | null;
  createdAt: string;
};

export type IntegrationsOverview = {
  settings: { kind: IntegrationKind; enabled: boolean }[];
  connections: ConnectionDto[];
};

const base = (orgId: string) => `/organizations/${orgId}/integrations`;

export const integrationsKey = (orgId: string) => ['integrations', orgId] as const;

export const integrationsApi = {
  overview: (orgId: string) => api<IntegrationsOverview>(base(orgId)),
  setEnabled: (orgId: string, kind: IntegrationKind, enabled: boolean) =>
    api<{ kind: IntegrationKind; enabled: boolean }>(`${base(orgId)}/settings/${kind}`, {
      method: 'PUT',
      body: { enabled },
    }),
  disable: (orgId: string, id: string) =>
    api<unknown>(`${base(orgId)}/connections/${id}/disable`, { method: 'POST' }),
  disconnect: (orgId: string, id: string) =>
    api<unknown>(`${base(orgId)}/connections/${id}`, { method: 'DELETE' }),
};
