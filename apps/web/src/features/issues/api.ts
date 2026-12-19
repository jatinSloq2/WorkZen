import type {
  AssignIssueInput,
  BulkIssuesInput,
  BulkResultDto,
  CloneIssueInput,
  CreateIssueInput,
  CreateIssueLinkInput,
  CreateLabelInput,
  IssueDetailDto,
  IssueListQuery,
  IssueMetaDto,
  IssueSummaryDto,
  MergeIssueInput,
  MoveIssueInput,
  LabelDto,
  Paginated,
  TransitionIssueInput,
  TrashListQuery,
  TrashedIssueDto,
  UpdateIssueInput,
  UpdateLabelInput,
} from '@work/shared';
import { api, queryString } from '@/lib/api-client';

export type IssueQuery = Partial<
  Pick<
    IssueListQuery,
    | 'page'
    | 'pageSize'
    | 'q'
    | 'projectId'
    | 'statusId'
    | 'category'
    | 'typeId'
    | 'priority'
    | 'assignee'
    | 'reporter'
    | 'labelId'
    | 'state'
    | 'overdue'
    | 'topLevel'
    | 'parentId'
    | 'epicId'
    | 'cf'
    | 'sort'
    | 'order'
  >
> & {
  /** The advanced filter tree as JSON text (Phase 11A). The API answers 400 when it is not valid. */
  filter?: string;
};

const base = (orgId: string) => `/organizations/${orgId}/issues`;
type One = { issue: IssueDetailDto };
const unwrap = (r: One) => r.issue;

export const issuesApi = {
  meta: (orgId: string) => api<IssueMetaDto>(`${base(orgId)}/meta`),
  list: (orgId: string, query: IssueQuery) =>
    api<Paginated<IssueSummaryDto>>(`${base(orgId)}${queryString(query)}`),
  get: (orgId: string, ref: string) => api<One>(`${base(orgId)}/${ref}`).then(unwrap),
  create: (orgId: string, body: CreateIssueInput) =>
    api<One>(base(orgId), { method: 'POST', body }).then(unwrap),
  update: (orgId: string, ref: string, body: UpdateIssueInput) =>
    api<One>(`${base(orgId)}/${ref}`, { method: 'PATCH', body }).then(unwrap),
  transition: (orgId: string, ref: string, body: TransitionIssueInput) =>
    api<One>(`${base(orgId)}/${ref}/transition`, { method: 'POST', body }).then(unwrap),
  assign: (orgId: string, ref: string, body: AssignIssueInput) =>
    api<One>(`${base(orgId)}/${ref}/assign`, { method: 'POST', body }).then(unwrap),
  remove: (orgId: string, ref: string) =>
    api<{ deleted: true }>(`${base(orgId)}/${ref}`, { method: 'DELETE' }),
  addLink: (orgId: string, ref: string, body: CreateIssueLinkInput) =>
    api<One>(`${base(orgId)}/${ref}/links`, { method: 'POST', body }).then(unwrap),
  bulk: (orgId: string, body: BulkIssuesInput) =>
    api<BulkResultDto>(`${base(orgId)}/bulk`, { method: 'POST', body }),
  clone: (orgId: string, ref: string, body: Partial<CloneIssueInput>) =>
    api<One>(`${base(orgId)}/${ref}/clone`, { method: 'POST', body }).then(unwrap),
  move: (orgId: string, ref: string, body: MoveIssueInput) =>
    api<One>(`${base(orgId)}/${ref}/move`, { method: 'POST', body }).then(unwrap),
  merge: (orgId: string, ref: string, body: MergeIssueInput) =>
    api<One>(`${base(orgId)}/${ref}/merge`, { method: 'POST', body }).then(unwrap),
  trash: (orgId: string, query: Partial<Pick<TrashListQuery, 'page' | 'pageSize' | 'projectId'>>) =>
    api<Paginated<TrashedIssueDto>>(`${base(orgId)}/trash${queryString(query)}`),
  restore: (orgId: string, id: string) =>
    api<One>(`${base(orgId)}/trash/${id}/restore`, { method: 'POST' }).then(unwrap),
  removeLink: (orgId: string, ref: string, linkId: string) =>
    api<One>(`${base(orgId)}/${ref}/links/${linkId}`, { method: 'DELETE' }).then(unwrap),
};

export const labelsApi = {
  list: (orgId: string) =>
    api<{ labels: (LabelDto & { issueCount: number })[] }>(`/organizations/${orgId}/labels`).then(
      (r) => r.labels,
    ),
  remove: (orgId: string, id: string) =>
    api<{ deleted: true }>(`/organizations/${orgId}/labels/${id}`, { method: 'DELETE' }),
  create: (orgId: string, body: CreateLabelInput) =>
    api<{ label: LabelDto }>(`/organizations/${orgId}/labels`, { method: 'POST', body }).then(
      (r) => r.label,
    ),
  update: (orgId: string, id: string, body: UpdateLabelInput) =>
    api<{ label: LabelDto }>(`/organizations/${orgId}/labels/${id}`, {
      method: 'PATCH',
      body,
    }).then((r) => r.label),
};
