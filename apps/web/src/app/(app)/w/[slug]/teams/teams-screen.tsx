'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, Users } from 'lucide-react';
import { useState } from 'react';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Button } from '@/components/ui/button';
import { Pagination } from '@/components/ui/pagination';
import { SearchInput } from '@/components/ui/search-input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { teamsApi } from '@/features/teams/api';
import { DepartmentsTab } from '@/features/teams/departments-tab';
import { teamsKey, useDepartments } from '@/features/teams/hooks';
import { TeamCard } from '@/features/teams/team-card';
import { TeamFormDialog } from '@/features/teams/team-form-dialog';
import { useDebouncedValue } from '@/hooks/use-debounced-value';

const PAGE_SIZE = 12;

function TeamsTab() {
  const { organization } = useOrg();
  const departments = useDepartments(organization.id);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [mine, setMine] = useState(false);
  const q = useDebouncedValue(search.trim());

  const query = {
    page,
    pageSize: PAGE_SIZE,
    q: q || undefined,
    departmentId: departmentId || undefined,
    mine: mine ? ('1' as const) : undefined,
  };
  const teams = useQuery({
    queryKey: [...teamsKey(organization.id), query],
    queryFn: () => teamsApi.list(organization.id, query),
    placeholderData: keepPreviousData,
  });
  const filtered = Boolean(q || departmentId || mine);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput
          label="Search teams"
          placeholder="Search teams"
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          className="w-full sm:w-72"
        />
        <Select
          aria-label="Filter by department"
          value={departmentId}
          onChange={(e) => {
            setDepartmentId(e.target.value);
            setPage(1);
          }}
          wrapperClassName="w-full sm:w-52"
        >
          <option value="">All departments</option>
          {departments.data?.items.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
        <Button
          variant={mine ? 'primary' : 'secondary'}
          aria-pressed={mine}
          onClick={() => {
            setMine((v) => !v);
            setPage(1);
          }}
        >
          My teams
        </Button>
      </div>

      {teams.isError ? (
        <EmptyState
          title="We couldn’t load the teams"
          action={<Button onClick={() => teams.refetch()}>Try again</Button>}
        />
      ) : teams.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-44" />
          ))}
        </div>
      ) : teams.data.items.length === 0 ? (
        <EmptyState
          icon={Users}
          title={filtered ? 'No teams match' : 'No teams yet'}
          description={
            filtered
              ? 'Try a different search or filter.'
              : 'Teams group the people who work together. An owner or admin can create the first one.'
          }
        />
      ) : (
        <>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {teams.data.items.map((t) => (
              <li key={t.id}>
                <TeamCard team={t} href={workspacePath(organization.slug, `/teams/${t.id}`)} />
              </li>
            ))}
          </ul>
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={teams.data.total}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}

export function TeamsScreen() {
  const { organization, can } = useOrg();
  const [creating, setCreating] = useState(false);
  const canCreate = can('teams.administer');

  return (
    <PageContainer>
      <PageHeader
        title="Teams"
        description={`The groups that work together in ${organization.name}.`}
        actions={
          canCreate && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" aria-hidden /> New team
            </Button>
          )
        }
      />
      <Tabs defaultValue="teams">
        <TabsList>
          <TabsTrigger value="teams">Teams</TabsTrigger>
          <TabsTrigger value="departments">Departments</TabsTrigger>
        </TabsList>
        <TabsContent value="teams" className="pt-5">
          <TeamsTab />
        </TabsContent>
        <TabsContent value="departments" className="pt-5">
          <div className="rounded-card border border-border bg-surface">
            <DepartmentsTab />
          </div>
        </TabsContent>
      </Tabs>
      {canCreate && <TeamFormDialog open={creating} onOpenChange={setCreating} />}
    </PageContainer>
  );
}
