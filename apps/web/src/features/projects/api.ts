import type {
  AddProjectMemberInput,
  AddProjectTeamInput,
  CreateMilestoneInput,
  CreateProjectInput,
  Paginated,
  ProjectDetailDto,
  ProjectListQuery,
  ProjectSummaryDto,
  UpdateMilestoneInput,
  UpdateProjectInput,
} from '@work/shared';
import { api, queryString } from '@/lib/api-client';

export type ProjectQuery = Partial<
  Pick<
    ProjectListQuery,
    | 'page'
    | 'pageSize'
    | 'q'
    | 'status'
    | 'priority'
    | 'visibility'
    | 'mine'
    | 'archived'
    | 'sort'
    | 'order'
  >
>;

const base = (orgId: string) => `/organizations/${orgId}/projects`;
type One = { project: ProjectDetailDto };
const unwrap = (r: One) => r.project;

export const projectsApi = {
  list: (orgId: string, query: ProjectQuery) =>
    api<Paginated<ProjectSummaryDto>>(`${base(orgId)}${queryString(query)}`),
  get: (orgId: string, id: string) => api<One>(`${base(orgId)}/${id}`).then(unwrap),
  create: (orgId: string, body: CreateProjectInput) =>
    api<One>(base(orgId), { method: 'POST', body }).then(unwrap),
  update: (orgId: string, id: string, body: UpdateProjectInput) =>
    api<One>(`${base(orgId)}/${id}`, { method: 'PATCH', body }).then(unwrap),
  archive: (orgId: string, id: string) =>
    api<One>(`${base(orgId)}/${id}/archive`, { method: 'POST' }).then(unwrap),
  unarchive: (orgId: string, id: string) =>
    api<One>(`${base(orgId)}/${id}/unarchive`, { method: 'POST' }).then(unwrap),

  addMember: (orgId: string, id: string, body: AddProjectMemberInput) =>
    api<One>(`${base(orgId)}/${id}/members`, { method: 'POST', body }).then(unwrap),
  removeMember: (orgId: string, id: string, memberId: string) =>
    api<One>(`${base(orgId)}/${id}/members/${memberId}`, { method: 'DELETE' }).then(unwrap),
  addTeam: (orgId: string, id: string, body: AddProjectTeamInput) =>
    api<One>(`${base(orgId)}/${id}/teams`, { method: 'POST', body }).then(unwrap),
  removeTeam: (orgId: string, id: string, teamId: string) =>
    api<One>(`${base(orgId)}/${id}/teams/${teamId}`, { method: 'DELETE' }).then(unwrap),

  addMilestone: (orgId: string, id: string, body: CreateMilestoneInput) =>
    api<One>(`${base(orgId)}/${id}/milestones`, { method: 'POST', body }).then(unwrap),
  updateMilestone: (orgId: string, id: string, milestoneId: string, body: UpdateMilestoneInput) =>
    api<One>(`${base(orgId)}/${id}/milestones/${milestoneId}`, { method: 'PATCH', body }).then(
      unwrap,
    ),
  removeMilestone: (orgId: string, id: string, milestoneId: string) =>
    api<One>(`${base(orgId)}/${id}/milestones/${milestoneId}`, { method: 'DELETE' }).then(unwrap),
};
