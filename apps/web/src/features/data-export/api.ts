import type { DataExportDownloadDto, DataExportDto, DataExportListDto } from '@work/shared';
import { api } from '@/lib/api-client';

const base = (orgId: string) => `/organizations/${orgId}/data-exports`;

export const dataExportsKey = (orgId: string) => ['data-exports', orgId] as const;

export const dataExportApi = {
  list: (orgId: string) => api<DataExportListDto>(base(orgId)),
  request: (orgId: string) =>
    api<{ export: DataExportDto }>(base(orgId), { method: 'POST' }).then((r) => r.export),
  /** Makes a fresh signed link (valid 24 hours) and writes the audit entry. */
  downloadLink: (orgId: string, exportId: string) =>
    api<DataExportDownloadDto>(`${base(orgId)}/${exportId}/download`, { method: 'POST' }),
};
