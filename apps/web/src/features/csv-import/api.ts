import type {
  ApplyImportPresetInput,
  CsvDelimiterName,
  ImportJobDto,
  ImportProblemsPageDto,
  ImportProblemsQuery,
  SaveImportMappingInput,
} from '@work/shared';
import type { ApiResponse } from '@work/shared';
import { ApiError, api, queryString } from '@/lib/api-client';

const root = (orgId: string, projectId: string) =>
  `/organizations/${orgId}/projects/${projectId}/imports`;

export type PresetResult = {
  import: ImportJobDto;
  matched: { field: string; header: string }[];
  unmatched: string[];
};

export type PreviewResult = { import: ImportJobDto; problems: ImportProblemsPageDto };

/** Sends the file as the raw request body (the server judges its type and size before reading it). */
async function upload(
  orgId: string,
  projectId: string,
  file: File,
  delimiter?: CsvDelimiterName,
): Promise<ImportJobDto> {
  const query = queryString({ filename: file.name, delimiter });
  let res: Response;
  try {
    res = await fetch(`/api/v1${root(orgId, projectId)}${query}`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/csv' },
      body: file,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Can’t reach the server. Check your connection and try again.');
  }
  const json = (await res.json().catch(() => null)) as ApiResponse<{ import: ImportJobDto }> | null;
  if (!res.ok || !json || !json.success) {
    const failure = json && !json.success ? json : undefined;
    throw new ApiError(res.status, failure?.code, failure?.message ?? 'The upload failed. Try again.', failure?.errors);
  }
  return json.data.import;
}

export const csvImportApi = {
  upload,
  get: async (orgId: string, projectId: string, id: string) =>
    (await api<{ import: ImportJobDto }>(`${root(orgId, projectId)}/${id}`)).import,
  saveMapping: async (orgId: string, projectId: string, id: string, body: SaveImportMappingInput) =>
    (await api<{ import: ImportJobDto }>(`${root(orgId, projectId)}/${id}/mapping`, { method: 'PUT', body })).import,
  applyPreset: (orgId: string, projectId: string, id: string, body: ApplyImportPresetInput) =>
    api<PresetResult>(`${root(orgId, projectId)}/${id}/preset`, { method: 'POST', body }),
  preview: (orgId: string, projectId: string, id: string) =>
    api<PreviewResult>(`${root(orgId, projectId)}/${id}/preview`, { method: 'POST' }),
  problems: (orgId: string, projectId: string, id: string, q: Partial<ImportProblemsQuery>) =>
    api<ImportProblemsPageDto>(
      `${root(orgId, projectId)}/${id}/problems${queryString({ page: q.page, severity: q.severity })}`,
    ),
  remove: (orgId: string, projectId: string, id: string) =>
    api<{ deleted: boolean }>(`${root(orgId, projectId)}/${id}`, { method: 'DELETE' }),
};
