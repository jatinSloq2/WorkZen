import type {
  CreateProjectFromTemplateForm,
  CreateProjectTemplateFromProjectInput,
  CreatedFromProjectTemplateDto,
  ProjectTemplateDto,
  ProjectTemplateForm,
} from '@work/shared';
import { api } from '@/lib/api-client';

const base = (orgId: string) => `/organizations/${orgId}/project-templates`;

export const projectTemplatesApi = {
  list: (orgId: string) =>
    api<{ templates: ProjectTemplateDto[] }>(base(orgId)).then((r) => r.templates),
  create: (orgId: string, body: ProjectTemplateForm) =>
    api<{ template: ProjectTemplateDto }>(base(orgId), { method: 'POST', body }).then(
      (r) => r.template,
    ),
  fromProject: (orgId: string, body: CreateProjectTemplateFromProjectInput) =>
    api<{ template: ProjectTemplateDto }>(`${base(orgId)}/from-project`, {
      method: 'POST',
      body,
    }).then((r) => r.template),
  update: (orgId: string, id: string, body: ProjectTemplateForm) =>
    api<{ template: ProjectTemplateDto }>(`${base(orgId)}/${id}`, { method: 'PUT', body }).then(
      (r) => r.template,
    ),
  remove: (orgId: string, id: string) =>
    api<{ deleted: true }>(`${base(orgId)}/${id}`, { method: 'DELETE' }),
  use: (orgId: string, id: string, body: CreateProjectFromTemplateForm) =>
    api<CreatedFromProjectTemplateDto>(`${base(orgId)}/${id}/projects`, {
      method: 'POST',
      body,
    }),
};
