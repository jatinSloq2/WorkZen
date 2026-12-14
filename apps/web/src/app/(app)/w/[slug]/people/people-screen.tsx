'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { type PersonDto } from '@work/shared';
import { Contact } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTable, type Column, type SortState } from '@/components/ui/data-table';
import { Pagination } from '@/components/ui/pagination';
import { SearchInput } from '@/components/ui/search-input';
import { Select } from '@/components/ui/select';
import { RoleBadge } from '@/features/members/role-badge';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { peopleApi } from '@/features/people/api';
import { teamsApi } from '@/features/teams/api';
import { useDepartments } from '@/features/teams/hooks';
import { useDebouncedValue } from '@/hooks/use-debounced-value';

const PAGE_SIZE = 25;

export function PeopleScreen() {
  const { organization } = useOrg();
  const departments = useDepartments(organization.id);
  const teamOptions = useQuery({
    queryKey: ['teams', organization.id, 'options'],
    queryFn: () => teamsApi.list(organization.id, { page: 1, pageSize: 100 }),
    staleTime: 30_000,
  });

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [teamId, setTeamId] = useState('');
  const [skill, setSkill] = useState('');
  const [sort, setSort] = useState<SortState>({ key: 'name', order: 'asc' });
  const q = useDebouncedValue(search.trim());
  const skillQuery = useDebouncedValue(skill.trim());

  const query = {
    page,
    pageSize: PAGE_SIZE,
    q: q || undefined,
    departmentId: departmentId || undefined,
    teamId: teamId || undefined,
    skill: skillQuery || undefined,
    sort: sort.key as 'name',
    order: sort.order,
  };
  const people = useQuery({
    queryKey: ['people', organization.id, query],
    queryFn: () => peopleApi.list(organization.id, query),
    placeholderData: keepPreviousData,
  });
  const reset = () => setPage(1);
  const filtered = Boolean(q || departmentId || teamId || skillQuery);

  const columns: Column<PersonDto>[] = [
    {
      key: 'person',
      header: 'Person',
      sortKey: 'name',
      cell: (p) => (
        <Link
          href={workspacePath(organization.slug, `/people/${p.id}`)}
          className="flex min-w-0 items-center gap-3 hover:underline"
        >
          <Avatar name={p.name} />
          <span className="min-w-0">
            <span className="block truncate font-semibold">{p.name}</span>
            {p.email && (
              <span className="block truncate text-xs text-muted-foreground">{p.email}</span>
            )}
          </span>
        </Link>
      ),
    },
    {
      key: 'designation',
      header: 'Designation',
      sortKey: 'designation',
      hideBelow: 'sm',
      cell: (p) => p.designation ?? <span className="text-subtle">Not set</span>,
    },
    {
      key: 'teams',
      header: 'Teams',
      hideBelow: 'md',
      cell: (p) =>
        p.teams.length === 0 ? (
          <span className="text-subtle">None</span>
        ) : (
          <span className="flex flex-wrap gap-1">
            {p.teams.slice(0, 3).map((t) => (
              <Badge key={t.id} tone={t.role === 'lead' ? 'primary' : 'neutral'}>
                {t.name}
              </Badge>
            ))}
            {p.teams.length > 3 && <Badge>+{p.teams.length - 3}</Badge>}
          </span>
        ),
    },
    {
      key: 'department',
      header: 'Department',
      hideBelow: 'lg',
      cell: (p) => p.department?.name ?? <span className="text-subtle">None</span>,
    },
    {
      key: 'role',
      header: 'Role',
      sortKey: 'role',
      hideBelow: 'lg',
      cell: (p) => <RoleBadge role={p.role} />,
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="People"
        description={`Who does what in ${organization.name}: roles, teams, skills and reporting lines.`}
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 p-4">
          <SearchInput
            label="Search people"
            placeholder="Search name, title or skill"
            value={search}
            onChange={(v) => {
              setSearch(v);
              reset();
            }}
            className="w-full sm:w-72"
          />
          <Select
            aria-label="Filter by team"
            value={teamId}
            onChange={(e) => {
              setTeamId(e.target.value);
              reset();
            }}
            wrapperClassName="w-full sm:w-44"
          >
            <option value="">All teams</option>
            {teamOptions.data?.items.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Filter by department"
            value={departmentId}
            onChange={(e) => {
              setDepartmentId(e.target.value);
              reset();
            }}
            wrapperClassName="w-full sm:w-44"
          >
            <option value="">All departments</option>
            {departments.data?.items.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
          <SearchInput
            label="Filter by exact skill"
            placeholder="Exact skill"
            value={skill}
            onChange={(v) => {
              setSkill(v);
              reset();
            }}
            className="w-full sm:w-40"
          />
        </div>
        {people.isError ? (
          <EmptyState
            title="We couldn’t load the people"
            action={<Button onClick={() => people.refetch()}>Try again</Button>}
          />
        ) : (
          <DataTable
            caption="People in the workspace"
            columns={columns}
            rows={people.data?.items ?? []}
            getRowId={(p) => p.id}
            loading={people.isPending}
            sort={sort}
            onSortChange={(s) => {
              setSort(s);
              reset();
            }}
            empty={
              <EmptyState
                icon={Contact}
                title={filtered ? 'No one matches' : 'No people yet'}
                description={filtered ? 'Try different filters.' : undefined}
              />
            }
          />
        )}
        {people.data && (
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={people.data.total}
            onPageChange={setPage}
          />
        )}
      </Card>
    </PageContainer>
  );
}
