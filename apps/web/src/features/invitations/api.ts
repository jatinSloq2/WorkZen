import type {
  InvitationDto,
  InvitationPreviewDto,
  InviteMemberInput,
  OrganizationSummaryDto,
  Paginated,
} from '@work/shared';
import { api, queryString } from '@/lib/api-client';

export const invitationsApi = {
  list: (orgId: string, page: number) =>
    api<Paginated<InvitationDto>>(`/organizations/${orgId}/invitations${queryString({ page })}`),
  invite: (orgId: string, body: InviteMemberInput) =>
    api<{ invitation: InvitationDto }>(`/organizations/${orgId}/invitations`, {
      method: 'POST',
      body,
    }).then((r) => r.invitation),
  resend: (orgId: string, id: string) =>
    api<{ invitation: InvitationDto }>(`/organizations/${orgId}/invitations/${id}/resend`, {
      method: 'POST',
    }).then((r) => r.invitation),
  revoke: (orgId: string, id: string) =>
    api<{ message: string }>(`/organizations/${orgId}/invitations/${id}`, { method: 'DELETE' }),
  preview: (token: string) =>
    api<{ invitation: InvitationPreviewDto }>('/invitations/preview', {
      method: 'POST',
      body: { token },
    }).then((r) => r.invitation),
  accept: (token: string) =>
    api<{ organization: OrganizationSummaryDto }>('/invitations/accept', {
      method: 'POST',
      body: { token },
    }).then((r) => r.organization),
};
