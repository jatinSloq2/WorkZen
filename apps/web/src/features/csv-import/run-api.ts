import type { ImportJobDto, ImportReportLinkDto } from '@work/shared';
import { api } from '@/lib/api-client';

// Phase 12B-2b: confirm, progress, cancel, report.
const root = (orgId: string, projectId: string) =>
  `/organizations/${orgId}/projects/${projectId}/imports`;

export const csvImportRunApi = {
  confirm: async (orgId: string, projectId: string, id: string) =>
    (await api<{ import: ImportJobDto }>(`${root(orgId, projectId)}/${id}/confirm`, { method: 'POST' })).import,
  progress: async (orgId: string, projectId: string, id: string) =>
    (await api<{ import: ImportJobDto }>(`${root(orgId, projectId)}/${id}/progress`)).import,
  cancel: async (orgId: string, projectId: string, id: string) =>
    (await api<{ import: ImportJobDto }>(`${root(orgId, projectId)}/${id}/cancel`, { method: 'POST' })).import,
  report: (orgId: string, projectId: string, id: string) =>
    api<ImportReportLinkDto>(`${root(orgId, projectId)}/${id}/report`),
};
