'use client';

import { useQuery } from '@tanstack/react-query';
import { IMPORT_FIELD_LABELS, type ImportJobDto, type ImportField } from '@work/shared';
import { useState } from 'react';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/select';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useOrg } from '@/features/organizations/org-context';
import { csvImportApi } from './api';

const fieldName = (field: string | null) =>
  !field ? 'Row' : field.startsWith('customFields.') ? field.slice('customFields.'.length) : (IMPORT_FIELD_LABELS[field as ImportField] ?? field);

function Count({ label, value, tone }: { label: string; value: number; tone?: 'danger' | 'warning' | 'success' }) {
  return (
    <div className="rounded-card border border-border p-3">
      <p className="text-xs text-subtle">{label}</p>
      <p className={`text-2xl font-semibold ${tone === 'danger' && value > 0 ? 'text-danger' : ''}`}>
        {value.toLocaleString()}
      </p>
    </div>
  );
}

/** The result of the last check: counts, what the mapping got wrong, and every problem row. */
export function PreviewResults({ job }: { job: ImportJobDto }) {
  const { organization } = useOrg();
  const [page, setPage] = useState(1);
  const [severity, setSeverity] = useState<'all' | 'error' | 'warning'>('all');
  const summary = job.preview;

  const problems = useQuery({
    queryKey: ['csv-import-problems', job.id, summary?.checkedAt, page, severity],
    queryFn: () => csvImportApi.problems(organization.id, job.projectId, job.id, { page, severity }),
    enabled: !!summary && summary.rowsWithErrors + summary.rowsWithWarnings > 0,
  });

  if (!summary) return null;
  const withProblems = summary.rowsWithErrors + summary.rowsWithWarnings;
  const pages = problems.data ? Math.max(1, Math.ceil(problems.data.total / problems.data.pageSize)) : 1;

  return (
    <section aria-labelledby="results-heading" className="space-y-4">
      <h2 id="results-heading" className="text-lg font-semibold">
        What would happen
      </h2>
      <div aria-live="polite" className="space-y-4">
        {summary.canImport ? (
          <Alert variant="success">
            <p className="font-medium">
              {summary.rowsClean + summary.rowsWithWarnings} of {summary.totalRows} rows are ready.
            </p>
            <p>Nothing has been created. {summary.rowsWithWarnings > 0 && 'Read the warnings below first.'}</p>
          </Alert>
        ) : (
          <Alert variant="error">
            <p className="font-medium">This file cannot be imported yet.</p>
            <p>
              Fix the problems below in the file or in the mapping, then check the file again. Nothing has
              been created.
            </p>
          </Alert>
        )}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Count label="Rows in the file" value={summary.totalRows} />
          <Count label="Rows with errors" value={summary.rowsWithErrors} tone="danger" />
          <Count label="Rows with warnings" value={summary.rowsWithWarnings} tone="warning" />
          <Count label="Rows ready as they are" value={summary.rowsClean} tone="success" />
        </div>
        {summary.emptyRows > 0 && (
          <p className="text-xs text-subtle">
            {summary.emptyRows} empty {summary.emptyRows === 1 ? 'row was' : 'rows were'} left out.
          </p>
        )}
      </div>

      {summary.mappingProblems.length > 0 && (
        <Alert variant={summary.mappingProblems.some((p) => p.severity === 'error') ? 'error' : 'warning'}>
          <p className="font-medium">About the mapping</p>
          <ul className="list-disc space-y-1 pl-4">
            {summary.mappingProblems.map((p, i) => (
              <li key={i}>{p.message}</li>
            ))}
          </ul>
        </Alert>
      )}

      {summary.statusPlans.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Statuses that cannot be set directly</h3>
          <p className="text-xs text-subtle">
            An issue is created in Backlog or To Do. Any other status needs the workflow’s steps, and Done
            needs an approval when the project requires review.
          </p>
          <ul className="space-y-1 text-[13px]">
            {summary.statusPlans.map((p) => (
              <li key={p.status.id}>
                <strong>{p.status.name}</strong> ({p.rows} {p.rows === 1 ? 'row' : 'rows'}) would end in{' '}
                <strong>{p.landsIn.name}</strong>
                {p.kind === 'approval' && ', waiting for an approval'}
                {p.kind === 'unreachable' && ', because the workflow has no path to it'}.
              </li>
            ))}
          </ul>
        </div>
      )}

      {summary.labelsToCreate.length > 0 && (
        <p className="text-[13px]">
          <strong>{summary.labelsToCreate.length}</strong> new{' '}
          {summary.labelsToCreate.length === 1 ? 'label' : 'labels'} would be created:{' '}
          {summary.labelsToCreate.slice(0, 20).join(', ')}
          {summary.labelsToCreate.length > 20 && '…'}
        </p>
      )}

      {withProblems > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h3 className="text-sm font-semibold">Rows with problems</h3>
            <SelectField
              aria-label="Show"
              value={severity}
              onValueChange={(v) => {
                setSeverity(v as typeof severity);
                setPage(1);
              }}
              options={[
                { value: 'all', label: 'Errors and warnings' },
                { value: 'error', label: 'Errors only' },
                { value: 'warning', label: 'Warnings only' },
              ]}
              className="w-52"
            />
          </div>
          {summary.problemsTruncated && (
            <Alert variant="warning">
              <p>
                Only the first {summary.keptProblemRows.toLocaleString()} rows with problems are listed.
                The counts above are exact. Fix these and check the file again.
              </p>
            </Alert>
          )}
          {problems.isPending && <LoadingState label="Loading problems" />}
          {problems.isError && (
            <Alert variant="error">
              <p>We couldn’t load the problems.</p>
              <Button size="sm" variant="secondary" onClick={() => problems.refetch()}>
                Try again
              </Button>
            </Alert>
          )}
          {problems.data && problems.data.rows.length === 0 && (
            <EmptyState title="Nothing to show" description="No rows match this filter." />
          )}
          {problems.data && problems.data.rows.length > 0 && (
            <div className="overflow-x-auto rounded-card border border-border">
              <Table>
                <TableCaption className="sr-only">Rows of the file with problems</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-20">Row</TableHead>
                    <TableHead>Title</TableHead>
                    <TableHead>Problem</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {problems.data.rows.map((r) => (
                    <TableRow key={r.row}>
                      <TableCell className="align-top font-medium">{r.row}</TableCell>
                      <TableCell className="max-w-56 truncate align-top">{r.title ?? '—'}</TableCell>
                      <TableCell>
                        <ul className="space-y-1">
                          {r.problems.map((p, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <Badge tone={p.severity === 'error' ? 'danger' : 'warning'}>
                                {p.severity === 'error' ? 'Error' : 'Warning'}
                              </Badge>
                              <span className="text-[13px]">
                                <span className="text-subtle">{fieldName(p.field)}: </span>
                                {p.message}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {pages > 1 && (
            <div className="flex items-center justify-between">
              <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <span className="text-xs text-subtle">
                Page {page} of {pages}
              </span>
              <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
