'use client';

import { PageContainer, PageHeader } from '@/components/layout/page';
import { useOrg } from '@/features/organizations/org-context';
import { ExportCsvButton } from '@/features/issues/export-csv-button';
import { IssueList } from '@/features/issues/issue-list';

export function IssuesScreen() {
  const { organization } = useOrg();
  return (
    <PageContainer>
      <PageHeader title="Issues" description={`All work you can see in ${organization.name}.`} />
      <ExportCsvButton />
      <IssueList canCreateIn />
    </PageContainer>
  );
}
