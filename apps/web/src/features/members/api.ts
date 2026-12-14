import type { ChangeRoleInput, MemberDto, MemberListQuery, Paginated, Role } from '@work/shared';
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
};
