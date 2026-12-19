import type {
  CreatedFromTemplateDto,
  IssueTemplateDto,
  IssueTemplateForm,
  UseIssueTemplateInput,
} from '@work/shared';
import { api, queryString } from '@/lib/api-client';

const base = (orgId: string) => `/organizations/${orgId}/issue-templates`;

export const templatesApi = {
  list: (orgId: string, projectId?: string) =>
    api<{ templates: IssueTemplateDto[] }>(`${base(orgId)}${queryString({ projectId })}`).then(
      (r) => r.templates,
    ),
  create: (orgId: string, body: IssueTemplateForm) =>
    api<{ template: IssueTemplateDto }>(base(orgId), { method: 'POST', body }).then(
      (r) => r.template,
    ),
  update: (orgId: string, id: string, body: IssueTemplateForm) =>
    api<{ template: IssueTemplateDto }>(`${base(orgId)}/${id}`, { method: 'PUT', body }).then(
      (r) => r.template,
    ),
  remove: (orgId: string, id: string) =>
    api<{ deleted: true }>(`${base(orgId)}/${id}`, { method: 'DELETE' }),
  use: (orgId: string, id: string, body: UseIssueTemplateInput) =>
    api<CreatedFromTemplateDto>(`${base(orgId)}/${id}/issues`, { method: 'POST', body }),
};
