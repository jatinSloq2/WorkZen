'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  createDepartmentSchema,
  type CreateDepartmentForm,
  type CreateDepartmentInput,
  type DepartmentDto,
} from '@work/shared';
import { Building2, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { EmptyState } from '@/components/layout/states';
import { TextareaField, TextField } from '@/components/text-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DataTable, type Column } from '@/components/ui/data-table';
import {
  ConfirmationDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { applyApiError } from '@/features/auth/form-errors';
import { useOrg } from '@/features/organizations/org-context';
import { departmentsApi } from './api';
import { departmentsKey, useRefreshTeams } from './hooks';

function DepartmentDialog({
  open,
  onOpenChange,
  department,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  department?: DepartmentDto;
}) {
  const { organization } = useOrg();
  const refresh = useRefreshTeams(organization.id);
  const [formError, setFormError] = useState<string>();
  const { register, handleSubmit, setError, reset, formState } = useForm<
    CreateDepartmentForm,
    unknown,
    CreateDepartmentInput
  >({
    resolver: zodResolver(createDepartmentSchema),
    defaultValues: { name: department?.name ?? '', description: department?.description ?? '' },
  });

  const save = useMutation({
    mutationFn: (body: CreateDepartmentInput) =>
      department
        ? departmentsApi.update(organization.id, department.id, body)
        : departmentsApi.create(organization.id, body),
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(undefined);
    try {
      await save.mutateAsync(values);
      toast.success(department ? 'Department updated' : 'Department created');
      refresh();
      reset({ name: '', description: '' });
      onOpenChange(false);
    } catch (err) {
      setFormError(applyApiError(err, setError));
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          reset({ name: department?.name ?? '', description: department?.description ?? '' });
          setFormError(undefined);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{department ? 'Edit department' : 'New department'}</DialogTitle>
          <DialogDescription>
            Departments group teams and people, for example Engineering or Sales.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}
          <TextField
            label="Name"
            autoFocus
            error={formState.errors.name?.message}
            {...register('name')}
          />
          <TextareaField
            label="Description (optional)"
            error={formState.errors.description?.message}
            {...register('description')}
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={formState.isSubmitting}>
              {department ? 'Save changes' : 'Create department'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Owners and admins manage departments. Everyone else sees them read-only. */
export function DepartmentsTab() {
  const { organization, can } = useOrg();
  const canManage = can('departments.manage');
  const refresh = useRefreshTeams(organization.id);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<DepartmentDto | null>(null);
  const [deleting, setDeleting] = useState<DepartmentDto | null>(null);

  const departments = useQuery({
    queryKey: [...departmentsKey(organization.id), 'all'],
    queryFn: () => departmentsApi.list(organization.id, { page: 1, pageSize: 100 }),
  });

  const columns: Column<DepartmentDto>[] = [
    {
      key: 'name',
      header: 'Department',
      cell: (d) => (
        <div className="min-w-0">
          <p className="truncate font-semibold">{d.name}</p>
          {d.description && (
            <p className="truncate text-xs text-muted-foreground">{d.description}</p>
          )}
        </div>
      ),
    },
    {
      key: 'teams',
      header: 'Teams',
      cell: (d) => <span className="tabular-nums">{d.teamCount}</span>,
    },
    {
      key: 'people',
      header: 'People',
      hideBelow: 'sm',
      cell: (d) => <span className="tabular-nums">{d.peopleCount}</span>,
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      cell: (d) =>
        canManage ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${d.name}`}>
                <MoreHorizontal className="size-4" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => setEditing(d)}>
                <Pencil className="size-4" aria-hidden /> Edit
              </DropdownMenuItem>
              <DropdownMenuItem destructive onSelect={() => setDeleting(d)}>
                <Trash2 className="size-4" aria-hidden /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null,
    },
  ];

  return (
    <>
      {canManage && (
        <div className="flex justify-end p-4">
          <Button variant="secondary" onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden /> New department
          </Button>
        </div>
      )}
      {departments.isError ? (
        <EmptyState
          title="We couldn’t load the departments"
          action={<Button onClick={() => departments.refetch()}>Try again</Button>}
        />
      ) : (
        <DataTable
          caption="Departments"
          columns={columns}
          rows={departments.data?.items ?? []}
          getRowId={(d) => d.id}
          loading={departments.isPending}
          skeletonRows={3}
          empty={
            <EmptyState
              icon={Building2}
              title="No departments yet"
              description={
                canManage
                  ? 'Create departments to group your teams and people.'
                  : 'An owner or admin can create departments.'
              }
            />
          }
        />
      )}

      {canManage && (
        <>
          <DepartmentDialog open={creating} onOpenChange={setCreating} />
          {editing && (
            <DepartmentDialog
              key={editing.id}
              open
              onOpenChange={(o) => !o && setEditing(null)}
              department={editing}
            />
          )}
          <ConfirmationDialog
            open={deleting !== null}
            onOpenChange={(o) => !o && setDeleting(null)}
            title={`Delete ${deleting?.name}?`}
            description={
              deleting && deleting.teamCount + deleting.peopleCount > 0
                ? `Its ${deleting.teamCount} team(s) and ${deleting.peopleCount} person/people stay in the workspace, but lose this department.`
                : 'Nothing is attached to this department.'
            }
            confirmLabel="Delete department"
            onConfirm={async () => {
              await departmentsApi.remove(organization.id, deleting!.id);
              toast.success('Department deleted');
              refresh();
            }}
          />
        </>
      )}
    </>
  );
}
