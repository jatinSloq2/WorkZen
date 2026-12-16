import type {
  CreateCustomFieldInput,
  CustomFieldDto,
  CustomFieldListQuery,
  UpdateCustomFieldInput,
} from '@work/shared';
import { api, queryString } from '@/lib/api-client';

const base = (orgId: string) => `/organizations/${orgId}/custom-fields`;
type Many = { fields: CustomFieldDto[] };
type One = { field: CustomFieldDto };

export const customFieldsApi = {
  list: (orgId: string, query: Partial<Pick<CustomFieldListQuery, 'projectId' | 'state'>> = {}) =>
    api<Many>(`${base(orgId)}${queryString(query)}`).then((r) => r.fields),
  create: (orgId: string, body: CreateCustomFieldInput) =>
    api<One>(base(orgId), { method: 'POST', body }).then((r) => r.field),
  update: (orgId: string, id: string, body: UpdateCustomFieldInput) =>
    api<One>(`${base(orgId)}/${id}`, { method: 'PATCH', body }).then((r) => r.field),
  remove: (orgId: string, id: string) =>
    api<{ deleted: true }>(`${base(orgId)}/${id}`, { method: 'DELETE' }),
  purge: (orgId: string, id: string) =>
    api<{ purged: true }>(`${base(orgId)}/${id}/purge`, { method: 'POST' }),
};
