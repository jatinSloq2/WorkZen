'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CUSTOM_FIELD_TYPE_LABELS, type CustomFieldDto } from '@work/shared';
import { Plus, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTable, type Column } from '@/components/ui/data-table';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { useOrg } from '@/features/organizations/org-context';
import { customFieldsApi } from './api';
import { FieldFormDialog } from './field-form-dialog';
import { customFieldsKey } from './hooks';

export function CustomFieldsScreen() {
  const { organization, can } = useOrg();
  const allowed = can('custom_fields.manage');
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<CustomFieldDto | 'new' | null>(null);
  const [removing, setRemoving] = useState<CustomFieldDto | null>(null);
  const [purging, setPurging] = useState<CustomFieldDto | null>(null);

  const live = useQuery({
    queryKey: [...customFieldsKey(organization.id), 'admin', 'active'],
    queryFn: () => customFieldsApi.list(organization.id, { state: 'active' }),
    enabled: allowed,
  });
  const deleted = useQuery({
    queryKey: [...customFieldsKey(organization.id), 'admin', 'deleted'],
    queryFn: () => customFieldsApi.list(organization.id, { state: 'deleted' }),
    enabled: allowed,
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: customFieldsKey(organization.id) });
    void queryClient.invalidateQueries({ queryKey: ['issues', organization.id] });
  };

  if (!allowed) {
    return (
      <PageContainer>
        <EmptyState
          title="Only owners and admins manage custom fields"
          description="Ask an admin if you need a field added."
        />
      </PageContainer>
    );
  }

  const columns: Column<CustomFieldDto>[] = [
    {
      key: 'name',
      header: 'Field',
      cell: (f) => (
        <div>
          <p className="font-semibold">{f.name}</p>
          {f.description && <p className="text-xs text-muted-foreground">{f.description}</p>}
        </div>
      ),
    },
    { key: 'type', header: 'Type', cell: (f) => CUSTOM_FIELD_TYPE_LABELS[f.type] },
    {
      key: 'scope',
      header: 'Applies to',
      hideBelow: 'md',
      cell: (f) =>
        f.scope === 'organization' ? 'Every project' : `${f.projectIds.length} project(s)`,
    },
    {
      key: 'required',
      header: 'Required',
      hideBelow: 'md',
      cell: (f) => (f.required ? <Badge tone="warning">Required</Badge> : '—'),
    },
    {
      key: 'used',
      header: 'Issues with a value',
      hideBelow: 'lg',
      cell: (f) => <span className="tabular-nums">{f.valueCount ?? 0}</span>,
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Custom fields"
        description="Extra information on issues, for the whole workspace or chosen projects."
        actions={
          <Button onClick={() => setEditing('new')}>
            <Plus className="size-4" aria-hidden /> New field
          </Button>
        }
      />
      <Card>
        <DataTable
          caption="Custom fields"
          columns={[
            ...columns,
            {
              key: 'actions',
              header: '',
              cell: (f) => (
                <span className="flex justify-end gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(f)}>
                    Edit
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setRemoving(f)}>
                    Delete
                  </Button>
                </span>
              ),
            },
          ]}
          rows={live.data ?? []}
          getRowId={(f) => f.id}
          loading={live.isPending}
          empty={
            <EmptyState
              icon={SlidersHorizontal}
              title="No custom fields yet"
              description="Add a field such as Customer, Story points or Release date."
              action={<Button onClick={() => setEditing('new')}>New field</Button>}
            />
          }
        />
      </Card>

      {(deleted.data?.length ?? 0) > 0 && (
        <Card className="mt-6">
          <div className="p-4">
            <h2 className="font-semibold">Deleted fields</h2>
            <p className="text-[13px] text-muted-foreground">
              Hidden everywhere, but their values are kept until you purge the field.
            </p>
          </div>
          <DataTable
            caption="Deleted custom fields"
            columns={[
              ...columns.slice(0, 2),
              columns[4]!,
              {
                key: 'actions',
                header: '',
                cell: (f: CustomFieldDto) => (
                  <span className="flex justify-end">
                    <Button variant="ghost" size="sm" onClick={() => setPurging(f)}>
                      Purge
                    </Button>
                  </span>
                ),
              },
            ]}
            rows={deleted.data ?? []}
            getRowId={(f) => f.id}
          />
        </Card>
      )}

      {editing && (
        <FieldFormDialog
          // A fresh form per field, so its drafts start from the stored values.
          key={editing === 'new' ? 'new' : editing.id}
          open
          onOpenChange={(o) => !o && setEditing(null)}
          field={editing === 'new' ? undefined : editing}
          onSaved={refresh}
        />
      )}
      <ConfirmationDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Delete “${removing?.name}”?`}
        description="The field disappears from forms, pages, columns and filters. Its values are kept until you purge it."
        confirmLabel="Delete field"
        onConfirm={async () => {
          await customFieldsApi.remove(organization.id, removing!.id);
          toast.success('Field deleted');
          setRemoving(null);
          refresh();
        }}
      />
      <ConfirmationDialog
        open={Boolean(purging)}
        onOpenChange={(o) => !o && setPurging(null)}
        title={`Purge “${purging?.name}”?`}
        description="This permanently removes the field and every value stored in it. It cannot be undone."
        confirmLabel="Purge permanently"
        onConfirm={async () => {
          await customFieldsApi.purge(organization.id, purging!.id);
          toast.success('Field purged');
          setPurging(null);
          refresh();
        }}
      />
    </PageContainer>
  );
}
