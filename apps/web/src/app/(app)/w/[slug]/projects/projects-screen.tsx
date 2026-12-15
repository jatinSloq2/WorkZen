'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  PROJECT_PRIORITIES,
  PROJECT_PRIORITY_LABELS,
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  type ProjectPriority,
  type ProjectStatus,
} from '@work/shared';
import { FolderKanban, Plus } from 'lucide-react';
import { useState } from 'react';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Button } from '@/components/ui/button';
import { Pagination } from '@/components/ui/pagination';
import { SearchInput } from '@/components/ui/search-input';
import { SelectField } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { projectsApi } from '@/features/projects/api';
import { projectsKey } from '@/features/projects/hooks';
import { ProjectCard } from '@/features/projects/project-card';
import { ProjectFormDialog } from '@/features/projects/project-form-dialog';
import { useDebouncedValue } from '@/hooks/use-debounced-value';

const PAGE_SIZE = 12;

export function ProjectsScreen() {
  const { organization, can } = useOrg();
  const [creating, setCreating] = useState(false);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [mine, setMine] = useState(false);
  const [archived, setArchived] = useState(false);
  const q = useDebouncedValue(search.trim());

  const query = {
    page,
    pageSize: PAGE_SIZE,
    q: q || undefined,
    status: (status || undefined) as ProjectStatus | undefined,
    priority: (priority || undefined) as ProjectPriority | undefined,
    mine: mine ? ('1' as const) : undefined,
    archived: archived ? ('1' as const) : ('0' as const),
  };
  const projects = useQuery({
    queryKey: [...projectsKey(organization.id), query],
    queryFn: () => projectsApi.list(organization.id, query),
    placeholderData: keepPreviousData,
  });
  const filtered = Boolean(q || status || priority || mine);
  const reset = () => setPage(1);

  return (
    <PageContainer>
      <PageHeader
        title="Projects"
        description={`Where work is planned in ${organization.name}.`}
        actions={
          can('projects.create') && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" aria-hidden /> New project
            </Button>
          )
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <SearchInput
          label="Search projects"
          placeholder="Search name or key"
          value={search}
          onChange={(v) => {
            setSearch(v);
            reset();
          }}
          className="w-full sm:w-72"
        />
        <SelectField
          aria-label="Filter by status"
          value={status}
          onValueChange={(v) => {
            setStatus(v);
            reset();
          }}
          className="w-full sm:w-40"
          options={[
            { value: '', label: 'Any status' },
            ...PROJECT_STATUSES.map((s) => ({ value: s, label: PROJECT_STATUS_LABELS[s] })),
          ]}
        />
        <SelectField
          aria-label="Filter by priority"
          value={priority}
          onValueChange={(v) => {
            setPriority(v);
            reset();
          }}
          className="w-full sm:w-40"
          options={[
            { value: '', label: 'Any priority' },
            ...PROJECT_PRIORITIES.map((p) => ({ value: p, label: PROJECT_PRIORITY_LABELS[p] })),
          ]}
        />
        <Button
          variant={mine ? 'primary' : 'secondary'}
          aria-pressed={mine}
          onClick={() => {
            setMine((v) => !v);
            reset();
          }}
        >
          My projects
        </Button>
        <Button
          variant={archived ? 'primary' : 'secondary'}
          aria-pressed={archived}
          onClick={() => {
            setArchived((v) => !v);
            reset();
          }}
        >
          Archived
        </Button>
      </div>

      {projects.isError ? (
        <EmptyState
          title="We couldn’t load the projects"
          action={<Button onClick={() => projects.refetch()}>Try again</Button>}
        />
      ) : projects.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-60" />
          ))}
        </div>
      ) : projects.data.items.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title={
            archived ? 'No archived projects' : filtered ? 'No projects match' : 'No projects yet'
          }
          description={
            filtered
              ? 'Try a different search or filter.'
              : archived
                ? 'Projects you archive show here.'
                : can('projects.create')
                  ? 'Create the first project to plan work, people and deadlines.'
                  : 'A manager, admin or owner can create projects.'
          }
          action={
            !filtered && !archived && can('projects.create') ? (
              <Button onClick={() => setCreating(true)}>
                <Plus className="size-4" aria-hidden /> New project
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {projects.data.items.map((p) => (
              <li key={p.id}>
                <ProjectCard
                  project={p}
                  href={workspacePath(organization.slug, `/projects/${p.id}`)}
                />
              </li>
            ))}
          </ul>
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={projects.data.total}
            onPageChange={setPage}
          />
        </>
      )}

      {can('projects.create') && <ProjectFormDialog open={creating} onOpenChange={setCreating} />}
    </PageContainer>
  );
}
