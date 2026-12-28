import { api } from '@/lib/api-client';

export type GithubStatus = {
  configured: boolean;
  account: string | null;
  repositories: { id: string; fullName: string; private: boolean }[];
};
export type ProjectRepositories = {
  active: boolean;
  canManage: boolean;
  linked: { id: string; fullName: string; linkedBy: string | null }[];
  available: { id: string; fullName: string }[];
};
export type Development = {
  available: boolean;
  canEdit: boolean;
  suggestedBranch: string;
  repositories: { id: string; fullName: string }[];
  branches: { id: string; name: string; repository: string; source: 'manual' | 'automatic' }[];
  pullRequests: {
    id: string;
    number: number;
    title: string;
    author: string;
    state: 'open' | 'draft' | 'merged' | 'closed';
    url: string;
    repository: string;
  }[];
};

const base = (orgId: string) => `/organizations/${orgId}/github`;

export const githubKey = (orgId: string, ...rest: string[]) => ['github', orgId, ...rest] as const;

export const githubApi = {
  status: (orgId: string) => api<GithubStatus>(base(orgId)),
  installUrl: (orgId: string) => api<{ url: string }>(`${base(orgId)}/install-url`),
  connect: (orgId: string, body: { code: string; installationId: number; state: string }) =>
    api<GithubStatus>(`${base(orgId)}/installation`, { method: 'POST', body }),
  sync: (orgId: string) => api<GithubStatus>(`${base(orgId)}/sync`, { method: 'POST' }),
  project: (orgId: string, projectId: string) =>
    api<ProjectRepositories>(`${base(orgId)}/projects/${projectId}`),
  link: (orgId: string, projectId: string, repositoryId: string) =>
    api<ProjectRepositories>(`${base(orgId)}/projects/${projectId}`, {
      method: 'POST',
      body: { repositoryId },
    }),
  unlink: (orgId: string, projectId: string, repositoryId: string) =>
    api<ProjectRepositories>(`${base(orgId)}/projects/${projectId}/${repositoryId}`, {
      method: 'DELETE',
    }),
  pulls: (orgId: string, projectId: string) =>
    api<Record<string, 'open' | 'merged'>>(`${base(orgId)}/projects/${projectId}/pulls`),
  issue: (orgId: string, ref: string) => api<Development>(`${base(orgId)}/issues/${ref}`),
  branches: (orgId: string, ref: string, repositoryId: string) =>
    api<string[]>(`${base(orgId)}/issues/${ref}/repositories/${repositoryId}/branches`),
  addBranch: (orgId: string, ref: string, body: { repositoryId: string; name: string }) =>
    api<Development>(`${base(orgId)}/issues/${ref}/branches`, { method: 'POST', body }),
  removeBranch: (orgId: string, ref: string, branchId: string) =>
    api<Development>(`${base(orgId)}/issues/${ref}/branches/${branchId}`, { method: 'DELETE' }),
};
