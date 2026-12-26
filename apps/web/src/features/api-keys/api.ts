import { api } from '@/lib/api-client';

/** The same lists as apps/api/src/modules/api-keys/api-keys.schemas.ts. The API checks them again. */
export const API_SCOPES = [
  'issues:read',
  'issues:write',
  'projects:read',
  'members:read',
  'comments:write',
] as const;
export type ApiScope = (typeof API_SCOPES)[number];
export const READ_SCOPES: readonly ApiScope[] = ['issues:read', 'projects:read', 'members:read'];

export type ApiSettings = { enabled: boolean; personalKeys: boolean };

export type ApiKeyDto = {
  id: string;
  name: string;
  prefix: string;
  scopes: ApiScope[];
  project: { id: string; key: string; name: string } | null;
  createdBy: { id: string; name: string } | null;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

export type CreateApiKeyBody = {
  name: string;
  scopes: ApiScope[];
  projectId: string | null;
  expiresAt: string | null;
};

const base = (orgId: string) => `/organizations/${orgId}/api-keys`;

export const apiKeysKey = (orgId: string) => ['api-keys', orgId] as const;
export const apiSettingsKey = (orgId: string) => ['api-settings', orgId] as const;

export const apiKeysApi = {
  settings: (orgId: string) => api<ApiSettings>(`${base(orgId)}/settings`),
  saveSettings: (orgId: string, body: ApiSettings) =>
    api<ApiSettings>(`${base(orgId)}/settings`, { method: 'PUT', body }),
  list: (orgId: string) => api<ApiKeyDto[]>(base(orgId)),
  create: (orgId: string, body: CreateApiKeyBody) =>
    api<{ apiKey: ApiKeyDto; key: string }>(base(orgId), { method: 'POST', body }),
  revoke: (orgId: string, id: string) => api<unknown>(`${base(orgId)}/${id}`, { method: 'DELETE' }),
};
