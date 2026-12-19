import type {
  ChangeRoleInput,
  MemberDto,
  MemberListQuery,
  OffboardInput,
  OffboardResultDto,
  OffboardingPreviewDto,
  Paginated,
  Role,
  TwoFactorResetDto,
  TwoFactorResetStateDto,
} from '@work/shared';
import { api, queryString } from '@/lib/api-client';

export type MemberQuery = Partial<
  Pick<MemberListQuery, 'page' | 'pageSize' | 'q' | 'role' | 'sort' | 'order'>
>;

export const membersApi = {
  list: (orgId: string, query: MemberQuery) =>
    api<Paginated<MemberDto>>(`/organizations/${orgId}/members${queryString(query)}`),
  changeRole: (orgId: string, memberId: string, role: Role) =>
    api<{ member: MemberDto }>(`/organizations/${orgId}/members/${memberId}`, {
      method: 'PATCH',
      body: { role } satisfies ChangeRoleInput,
    }),
  remove: (orgId: string, memberId: string) =>
    api<{ message: string }>(`/organizations/${orgId}/members/${memberId}`, { method: 'DELETE' }),
  transferOwnership: (orgId: string, memberId: string) =>
    api<{ message: string }>(`/organizations/${orgId}/members/${memberId}/transfer-ownership`, {
      method: 'POST',
    }),

  // Phase 13B
  offboardingPreview: (orgId: string, memberId: string) =>
    api<{ preview: OffboardingPreviewDto }>(
      `/organizations/${orgId}/members/${memberId}/offboarding`,
    ).then((r) => r.preview),
  offboard: (orgId: string, memberId: string, body: OffboardInput) =>
    api<{ result: OffboardResultDto }>(`/organizations/${orgId}/members/${memberId}/offboard`, {
      method: 'POST',
      body,
    }).then((r) => r.result),
  twoFactorReset: (orgId: string, memberId: string) =>
    api<{ reset: TwoFactorResetStateDto }>(
      `/organizations/${orgId}/members/${memberId}/two-factor-reset`,
    ).then((r) => r.reset),
  startTwoFactorReset: (orgId: string, memberId: string) =>
    api<{ reset: TwoFactorResetDto }>(
      `/organizations/${orgId}/members/${memberId}/two-factor-reset`,
      { method: 'POST' },
    ).then((r) => r.reset),
  cancelTwoFactorReset: (orgId: string, memberId: string) =>
    api<{ message: string }>(`/organizations/${orgId}/members/${memberId}/two-factor-reset`, {
      method: 'DELETE',
    }),
  /** Public: the token in the email link is the credential. */
  cancelTwoFactorResetByToken: (token: string) =>
    api<{ message: string }>('/two-factor-resets/cancel', { method: 'POST', body: { token } }),
};
