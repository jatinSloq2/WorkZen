import type {
  PlatformAuditEntryDto,
  PlatformHealthDto,
  PlatformMeDto,
  PlatformOrgDetailDto,
  PlatformOrgRowDto,
  PlatformPageDto,
  PlatformUsageDto,
} from '@work/shared';
import { api, queryString } from '@/lib/api-client';

const base = '/platform-admin';

export const platformKeys = {
  me: ['platform', 'me'] as const,
  orgs: (params: object) => ['platform', 'orgs', params] as const,
  org: (id: string) => ['platform', 'org', id] as const,
  health: ['platform', 'health'] as const,
  usage: ['platform', 'usage'] as const,
  audit: (params: object) => ['platform', 'audit', params] as const,
};

export type PlatformMailDto = {
  configured: boolean;
  redirectUri: string;
  email: string | null;
  connectedBy: string | null;
};

export const platformApi = {
  mail: () => api<PlatformMailDto>(`${base}/mail`),
  mailConnect: () => api<{ url: string }>(`${base}/mail/connect`, { method: 'POST' }),
  mailTest: () => api(`${base}/mail/test`, { method: 'POST' }),
  mailDisconnect: () => api(`${base}/mail/disconnect`, { method: 'POST' }),
  me: () => api<PlatformMeDto>(`${base}/me`),
  orgs: (p: { q?: string; status?: string; page?: number }) =>
    api<PlatformPageDto<PlatformOrgRowDto>>(`${base}/organizations${queryString(p)}`),
  org: (id: string) =>
    api<{ organization: PlatformOrgDetailDto }>(`${base}/organizations/${id}`).then(
      (r) => r.organization,
    ),
  suspend: (id: string, reason: string) =>
    api<{ organization: PlatformOrgDetailDto }>(`${base}/organizations/${id}/suspend`, {
      method: 'POST',
      body: { reason },
    }).then((r) => r.organization),
  reactivate: (id: string, reason: string) =>
    api<{ organization: PlatformOrgDetailDto }>(`${base}/organizations/${id}/reactivate`, {
      method: 'POST',
      body: { reason },
    }).then((r) => r.organization),
  health: () => api<PlatformHealthDto>(`${base}/health`),
  usage: () => api<PlatformUsageDto>(`${base}/usage`),
  audit: (p: { page?: number }) =>
    api<PlatformPageDto<PlatformAuditEntryDto>>(`${base}/audit${queryString(p)}`),
};
