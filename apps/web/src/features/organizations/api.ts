import type {
  CreateOrganizationInput,
  OrganizationSummaryDto,
  OverviewDto,
  UpdateOrganizationInput,
  OrganizationDto,
} from '@work/shared';
import { api } from '@/lib/api-client';

export const organizationsApi = {
  list: () =>
    api<{ organizations: OrganizationSummaryDto[] }>('/organizations').then((r) => r.organizations),
  create: (body: CreateOrganizationInput) =>
    api<{ organization: OrganizationSummaryDto }>('/organizations', { method: 'POST', body }).then(
      (r) => r.organization,
    ),
  update: (id: string, body: UpdateOrganizationInput) =>
    api<{ organization: OrganizationDto }>(`/organizations/${id}`, { method: 'PATCH', body }).then(
      (r) => r.organization,
    ),
  overview: (id: string) =>
    api<{ overview: OverviewDto }>(`/organizations/${id}/overview`).then((r) => r.overview),
};
