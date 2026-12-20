import type {
  MyReportDto,
  OrganizationReportDto,
  ProjectReportDto,
  ReportScopesDto,
  TeamReportDto,
} from '@work/shared';
import { api, queryString } from '@/lib/api-client';

/** The parameters every report takes. `filter` is the Phase 11A filter as JSON text. */
export type ReportParams = {
  from?: string;
  to?: string;
  groupBy?: 'week' | 'month';
  filter?: string;
  projectId?: string;
};

const base = (orgId: string) => `/organizations/${orgId}/reports`;

export const reportsKey = (orgId: string, ...rest: unknown[]) => ['reports', orgId, ...rest] as const;

export const reportsApi = {
  scopes: (orgId: string) =>
    api<{ scopes: ReportScopesDto }>(`${base(orgId)}/scopes`).then((r) => r.scopes),
  organization: (orgId: string, p: ReportParams) =>
    api<{ report: OrganizationReportDto }>(`${base(orgId)}/organization${queryString(p)}`).then((r) => r.report),
  project: (orgId: string, projectId: string, p: ReportParams) =>
    api<{ report: ProjectReportDto }>(`${base(orgId)}/projects/${projectId}${queryString(p)}`).then((r) => r.report),
  team: (orgId: string, teamId: string, p: ReportParams) =>
    api<{ report: TeamReportDto }>(`${base(orgId)}/teams/${teamId}${queryString(p)}`).then((r) => r.report),
  mine: (orgId: string, p: ReportParams) =>
    api<{ report: MyReportDto }>(`${base(orgId)}/mine${queryString(p)}`).then((r) => r.report),
};

/** The CSV address of a report. The server applies the same rules as for the screen. */
export const exportPath = (orgId: string, path: string, p: ReportParams) =>
  `/api/v1${base(orgId)}${path}/export${queryString(p)}`;
