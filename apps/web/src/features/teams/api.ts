import type {
  AddTeamMemberInput,
  CreateDepartmentInput,
  CreateTeamInput,
  DepartmentDto,
  DepartmentListQuery,
  Paginated,
  TeamDetailDto,
  TeamListQuery,
  TeamRole,
  TeamSummaryDto,
  UpdateDepartmentInput,
  UpdateTeamInput,
} from '@work/shared';
import { api, queryString } from '@/lib/api-client';

export type TeamQuery = Partial<
  Pick<TeamListQuery, 'page' | 'pageSize' | 'q' | 'departmentId' | 'mine' | 'sort' | 'order'>
>;

const base = (orgId: string) => `/organizations/${orgId}`;

export const teamsApi = {
  list: (orgId: string, query: TeamQuery) =>
    api<Paginated<TeamSummaryDto>>(`${base(orgId)}/teams${queryString(query)}`),
  get: (orgId: string, teamId: string) =>
    api<{ team: TeamDetailDto }>(`${base(orgId)}/teams/${teamId}`).then((r) => r.team),
  create: (orgId: string, body: CreateTeamInput) =>
    api<{ team: TeamDetailDto }>(`${base(orgId)}/teams`, { method: 'POST', body }).then(
      (r) => r.team,
    ),
  update: (orgId: string, teamId: string, body: UpdateTeamInput) =>
    api<{ team: TeamDetailDto }>(`${base(orgId)}/teams/${teamId}`, { method: 'PATCH', body }).then(
      (r) => r.team,
    ),
  remove: (orgId: string, teamId: string) =>
    api<{ message: string }>(`${base(orgId)}/teams/${teamId}`, { method: 'DELETE' }),
  addMember: (orgId: string, teamId: string, body: AddTeamMemberInput) =>
    api<{ team: TeamDetailDto }>(`${base(orgId)}/teams/${teamId}/members`, {
      method: 'POST',
      body,
    }).then((r) => r.team),
  changeRole: (orgId: string, teamId: string, memberId: string, role: TeamRole) =>
    api<{ team: TeamDetailDto }>(`${base(orgId)}/teams/${teamId}/members/${memberId}`, {
      method: 'PATCH',
      body: { role },
    }).then((r) => r.team),
  removeMember: (orgId: string, teamId: string, memberId: string) =>
    api<{ message: string }>(`${base(orgId)}/teams/${teamId}/members/${memberId}`, {
      method: 'DELETE',
    }),
};

export const departmentsApi = {
  list: (orgId: string, query: Partial<DepartmentListQuery> = {}) =>
    api<Paginated<DepartmentDto>>(`${base(orgId)}/departments${queryString(query)}`),
  create: (orgId: string, body: CreateDepartmentInput) =>
    api<{ department: DepartmentDto }>(`${base(orgId)}/departments`, { method: 'POST', body }).then(
      (r) => r.department,
    ),
  update: (orgId: string, id: string, body: UpdateDepartmentInput) =>
    api<{ department: DepartmentDto }>(`${base(orgId)}/departments/${id}`, {
      method: 'PATCH',
      body,
    }).then((r) => r.department),
  remove: (orgId: string, id: string) =>
    api<{ message: string }>(`${base(orgId)}/departments/${id}`, { method: 'DELETE' }),
};
