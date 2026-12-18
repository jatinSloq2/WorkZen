import type {
  BlockerDto,
  BlockerListDto,
  BlockerListQuery,
  BlockerSummaryDto,
  BlockerSummaryQuery,
  CreateWorkLogInput,
  DailyFeedDto,
  DailyFeedQuery,
  DailyUpdateDto,
  DecideReviewInput,
  IssueBlockersDto,
  IssueWorkLogsDto,
  MyDailyUpdateDto,
  RaiseBlockerInput,
  ResolveBlockerInput,
  ReviewEntryDto,
  ReviewPanelDto,
  SaveDailyUpdateInput,
  StopTimerInput,
  SubmitReviewInput,
  TimerStateDto,
  TimesheetDto,
  TimesheetQuery,
  UpdateWorkLogInput,
  WorkLogDto,
  WorkLogEditDto,
} from '@work/shared';
import { api, queryString } from '@/lib/api-client';

const base = (orgId: string) => `/organizations/${orgId}`;

/** Everything Phase 9 caches starts with this, so one invalidation refreshes all of it. */
export const accountabilityKey = (orgId: string) => ['accountability', orgId] as const;
export const reviewKey = (orgId: string, issueId: string) =>
  [...accountabilityKey(orgId), 'review', issueId] as const;
export const issueBlockersKey = (orgId: string, issueId: string) =>
  [...accountabilityKey(orgId), 'issue-blockers', issueId] as const;
export const issueWorkLogsKey = (orgId: string, issueId: string) =>
  [...accountabilityKey(orgId), 'work-logs', issueId] as const;
export const timerKey = (orgId: string) => [...accountabilityKey(orgId), 'timer'] as const;

type Query = Record<string, string | number | string[] | undefined>;

export const reviewsApi = {
  get: (orgId: string, issueId: string) =>
    api<{ review: ReviewPanelDto }>(`${base(orgId)}/issues/${issueId}/reviews`).then(
      (r) => r.review,
    ),
  submit: (orgId: string, issueId: string, body: SubmitReviewInput) =>
    api<{ review: ReviewEntryDto }>(`${base(orgId)}/issues/${issueId}/reviews/submit`, {
      method: 'POST',
      body,
    }).then((r) => r.review),
  decide: (orgId: string, issueId: string, body: DecideReviewInput) =>
    api<{ review: ReviewEntryDto }>(`${base(orgId)}/issues/${issueId}/reviews/decision`, {
      method: 'POST',
      body,
    }).then((r) => r.review),
};

export const blockersApi = {
  forIssue: (orgId: string, issueId: string) =>
    api<IssueBlockersDto>(`${base(orgId)}/issues/${issueId}/blockers`),
  raise: (orgId: string, issueId: string, body: RaiseBlockerInput) =>
    api<{ blocker: BlockerDto }>(`${base(orgId)}/issues/${issueId}/blockers`, {
      method: 'POST',
      body,
    }).then((r) => r.blocker),
  resolve: (orgId: string, issueId: string, blockerId: string, body: ResolveBlockerInput) =>
    api<{ blocker: BlockerDto }>(
      `${base(orgId)}/issues/${issueId}/blockers/${blockerId}/resolve`,
      { method: 'POST', body },
    ).then((r) => r.blocker),
  summary: (orgId: string, query: Partial<BlockerSummaryQuery>) =>
    api<BlockerSummaryDto>(`${base(orgId)}/blockers/summary${queryString(query as Query)}`),
  list: (orgId: string, query: Partial<BlockerListQuery>) =>
    api<BlockerListDto>(`${base(orgId)}/blockers${queryString(query as Query)}`),
};

export const workLogsApi = {
  forIssue: (orgId: string, issueId: string) =>
    api<IssueWorkLogsDto>(`${base(orgId)}/issues/${issueId}/work-logs`),
  create: (orgId: string, issueId: string, body: CreateWorkLogInput) =>
    api<{ workLog: WorkLogDto }>(`${base(orgId)}/issues/${issueId}/work-logs`, {
      method: 'POST',
      body,
    }).then((r) => r.workLog),
  update: (orgId: string, logId: string, body: UpdateWorkLogInput) =>
    api<{ workLog: WorkLogDto }>(`${base(orgId)}/work-logs/${logId}`, {
      method: 'PATCH',
      body,
    }).then((r) => r.workLog),
  remove: (orgId: string, logId: string, body: { reason?: string }) =>
    api<{ deleted: true }>(`${base(orgId)}/work-logs/${logId}`, { method: 'DELETE', body }),
  history: (orgId: string, logId: string) =>
    api<{ edits: WorkLogEditDto[] }>(`${base(orgId)}/work-logs/${logId}/history`).then(
      (r) => r.edits,
    ),
};

export const timerApi = {
  state: (orgId: string) => api<TimerStateDto>(`${base(orgId)}/timer`),
  start: (orgId: string, issueId: string) =>
    api<TimerStateDto>(`${base(orgId)}/timer`, { method: 'POST', body: { issueId } }),
  stop: (orgId: string, body: StopTimerInput) =>
    api<unknown>(`${base(orgId)}/timer/stop`, { method: 'POST', body }),
  discard: (orgId: string) => api<unknown>(`${base(orgId)}/timer`, { method: 'DELETE' }),
};

export const timesheetsApi = {
  get: (orgId: string, query: Partial<TimesheetQuery>) =>
    api<{ timesheet: TimesheetDto }>(`${base(orgId)}/timesheets${queryString(query as Query)}`).then(
      (r) => r.timesheet,
    ),
};

export const dailyUpdatesApi = {
  mine: (orgId: string, date?: string) =>
    api<MyDailyUpdateDto>(`${base(orgId)}/daily-updates/me${queryString({ date })}`),
  save: (orgId: string, body: SaveDailyUpdateInput) =>
    api<{ update: DailyUpdateDto }>(`${base(orgId)}/daily-updates/me`, { method: 'PUT', body }),
  feed: (orgId: string, query: Partial<DailyFeedQuery>) =>
    api<DailyFeedDto>(`${base(orgId)}/daily-updates${queryString(query as Query)}`),
};
