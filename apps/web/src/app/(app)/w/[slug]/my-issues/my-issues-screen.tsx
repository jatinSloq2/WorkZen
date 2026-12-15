'use client';

import { PageContainer, PageHeader } from '@/components/layout/page';
import { IssueList } from '@/features/issues/issue-list';

export function MyIssuesScreen() {
  return (
    <PageContainer>
      <PageHeader title="My issues" description="Work assigned to you, across every project." />
      <IssueList
        fixed={{ assignee: 'me' }}
        canCreateIn
        emptyHint="Nothing is assigned to you. Pick up an issue from a project, or ask a lead to assign one."
      />
    </PageContainer>
  );
}
