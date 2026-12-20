'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CSV_DELIMITER_NAMES, IMPORT_FIELD_LABELS, IMPORT_MAX_BYTES, IMPORT_MAX_COLUMNS, IMPORT_MAX_ROWS, type CsvDelimiterName, type ImportJobDto, type ImportPresetId } from '@work/shared';
import { ArrowLeft, Trash2, Upload } from 'lucide-react';
import Link from 'next/link';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { SelectField } from '@/components/ui/select';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { projectsApi } from '@/features/projects/api';
import { projectKey } from '@/features/projects/hooks';
import { ApiError } from '@/lib/api-client';
import { csvImportApi } from './api';
import { fromJob, toMapping, SINGLE_FIELDS, type FormState } from './form';
import { MappingForm } from './mapping-form';
import { PreviewResults } from './preview-results';

const message = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong. Try again.');

/**
 * Phase 12B-2a. Import issues from a CSV file, first half: upload, map the columns, check the file.
 * Checking creates nothing. The draft lives on the server for 24 hours, and its id is in the
 * address (?job=), so a reload comes back to it.
 */
export function ImportScreen() {
  const { projectId } = useParams<{ projectId: string }>();
  const { organization, can } = useOrg();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const jobId = params.get('job');
  const back = workspacePath(organization.slug, `/projects/${projectId}`);

  const project = useQuery({
    queryKey: projectKey(organization.id, projectId),
    queryFn: () => projectsApi.get(organization.id, projectId),
  });
  const jobKey = ['csv-import', organization.id, projectId, jobId] as const;
  const job = useQuery({
    queryKey: jobKey,
    queryFn: () => csvImportApi.get(organization.id, projectId, jobId!),
    enabled: !!jobId,
    retry: (count, err) => !(err instanceof ApiError && [404, 410].includes(err.status)) && count < 2,
  });

  const setJob = (next: ImportJobDto) => queryClient.setQueryData(['csv-import', organization.id, projectId, next.id], next);
  const goTo = (id: string | null) => router.replace(id ? `${pathname}?job=${id}` : pathname);

  if (project.isPending) return <LoadingState label="Loading project" />;
  if (project.isError) {
    return (
      <PageContainer>
        <EmptyState title="We couldn’t load this project" action={<Button onClick={() => project.refetch()}>Try again</Button>} />
      </PageContainer>
    );
  }
  const p = project.data.project;
  const allowed = can('import.manage') && p.access.canManage && !p.archivedAt;

  return (
    <PageContainer>
      <PageHeader
        title={`Import issues into ${p.name}`}
        description="Upload a CSV file, say what each column means, and check every row before anything is created."
        actions={
          <Button asChild variant="secondary">
            <Link href={back}>
              <ArrowLeft className="size-4" aria-hidden /> Back to the project
            </Link>
          </Button>
        }
      />
      {!allowed ? (
        <EmptyState
          title={p.archivedAt ? 'This project is archived' : 'You can’t import into this project'}
          description={p.archivedAt ? 'Restore it to import issues.' : 'Only owners, admins and the project’s manager can import issues.'}
        />
      ) : !jobId ? (
        <UploadCard projectId={projectId} onUploaded={(j) => { setJob(j); goTo(j.id); }} />
      ) : job.isPending ? (
        <LoadingState label="Loading your file" />
      ) : job.isError ? (
        <EmptyState
          title={job.error instanceof ApiError && job.error.status === 410 ? 'This import expired' : job.error instanceof ApiError && job.error.status === 404 ? 'This import does not exist' : 'We couldn’t load this import'}
          description={job.error instanceof ApiError && job.error.status !== 0 ? 'Upload the file again to start a new one.' : undefined}
          action={
            job.error instanceof ApiError && [404, 410].includes(job.error.status) ? (
              <Button onClick={() => goTo(null)}>Upload a file</Button>
            ) : (
              <Button onClick={() => job.refetch()}>Try again</Button>
            )
          }
        />
      ) : (
        <Draft key={`${job.data.id}:${JSON.stringify([job.data.mapping, job.data.options])}`} job={job.data} projectId={projectId} setJob={setJob} onDeleted={() => goTo(null)} />
      )}
    </PageContainer>
  );
}

function UploadCard({ projectId, onUploaded }: { projectId: string; onUploaded: (job: ImportJobDto) => void }) {
  const { organization } = useOrg();
  const fileId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [delimiter, setDelimiter] = useState<'' | CsvDelimiterName>('');
  const [error, setError] = useState<string | null>(null);

  const upload = useMutation({
    mutationFn: () => csvImportApi.upload(organization.id, projectId, file!, delimiter || undefined),
    onSuccess: onUploaded,
    onError: (err) => setError(message(err)),
  });

  function choose(f: File | null) {
    setError(null);
    if (f && f.size > IMPORT_MAX_BYTES) {
      setFile(null);
      setError(`This file is ${(f.size / (1024 * 1024)).toFixed(1)} MB. Files can be up to ${IMPORT_MAX_BYTES / (1024 * 1024)} MB.`);
      return;
    }
    setFile(f);
  }

  return (
    <div className="max-w-xl space-y-4 rounded-card border border-border p-5">
      <div className="space-y-1.5">
        <Label htmlFor={fileId}>CSV file</Label>
        <input
          ref={input}
          id={fileId}
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/plain"
          onChange={(e) => choose(e.target.files?.[0] ?? null)}
          className="block w-full text-[13px] file:mr-3 file:rounded-button file:border-2 file:border-border-strong file:bg-surface file:px-3 file:py-1.5"
          aria-describedby={`${fileId}-hint`}
        />
        <p id={`${fileId}-hint`} className="text-xs text-subtle">
          Save the file as CSV UTF-8. Up to {IMPORT_MAX_BYTES / (1024 * 1024)} MB, {IMPORT_MAX_ROWS.toLocaleString()} rows and {IMPORT_MAX_COLUMNS} columns.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="delimiter">Separator</Label>
        <SelectField
          id="delimiter"
          value={delimiter}
          onValueChange={(v) => setDelimiter(v as '' | CsvDelimiterName)}
          options={[{ value: '', label: 'Detect it' }, ...CSV_DELIMITER_NAMES.map((d) => ({ value: d, label: d[0]!.toUpperCase() + d.slice(1) }))]}
          className="w-48"
        />
      </div>
      {error && <Alert variant="error"><p>{error}</p></Alert>}
      <Button onClick={() => upload.mutate()} loading={upload.isPending} disabled={!file}>
        <Upload className="size-4" aria-hidden /> Upload and read the file
      </Button>
    </div>
  );
}

function Draft({
  job,
  projectId,
  setJob,
  onDeleted,
}: {
  job: ImportJobDto;
  projectId: string;
  setJob: (job: ImportJobDto) => void;
  onDeleted: () => void;
}) {
  const { organization } = useOrg();
  const [form, setForm] = useState<FormState>(() => fromJob(job));
  const [error, setError] = useState<string | null>(null);

  const mapping = toMapping(form);

  const preset = useMutation({
    mutationFn: (id: ImportPresetId) => csvImportApi.applyPreset(organization.id, projectId, job.id, { preset: id }),
    onSuccess: (r) => {
      setError(null);
      setJob(r.import);
      toast.success(`Mapped ${r.matched.length} ${r.matched.length === 1 ? 'column' : 'columns'}`);
    },
    onError: (err) => setError(message(err)),
  });

  const check = useMutation({
    mutationFn: async () => {
      await csvImportApi.saveMapping(organization.id, projectId, job.id, { mapping: mapping!, options: form.options });
      return csvImportApi.preview(organization.id, projectId, job.id);
    },
    onSuccess: (r) => {
      setError(null);
      setJob(r.import);
    },
    onError: (err) => setError(message(err)),
  });

  const remove = useMutation({
    mutationFn: () => csvImportApi.remove(organization.id, projectId, job.id),
    onSuccess: onDeleted,
    onError: (err) => setError(message(err)),
  });

  const busy = preset.isPending || check.isPending || remove.isPending;
  const mapped = SINGLE_FIELDS.filter((f) => form.columns[f]);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border p-3 text-[13px]">
        <p>
          <strong>{job.fileName}</strong> · {job.rowCount.toLocaleString()} rows · {job.headers.length} columns ·{' '}
          {job.delimiter} separated
        </p>
        <Button variant="destructive-ghost" size="sm" onClick={() => remove.mutate()} loading={remove.isPending} disabled={busy && !remove.isPending}>
          <Trash2 className="size-4" aria-hidden /> Discard this file
        </Button>
      </div>

      {job.fileProblems.length > 0 && (
        <Alert variant={job.fileProblems.some((f) => f.code === 'RAGGED_ROW' || f.code === 'BAD_QUOTE') ? 'warning' : 'info'}>
          <p className="font-medium">Notes about the file</p>
          <ul className="list-disc space-y-1 pl-4">
            {job.fileProblems.slice(0, 8).map((f, i) => (
              <li key={i}>{f.message}</li>
            ))}
          </ul>
          {job.fileProblems.length > 8 && <p>and {job.fileProblems.length - 8} more. Rows with a wrong number of values are listed as errors when you check the file.</p>}
        </Alert>
      )}

      <MappingForm job={job} form={form} onChange={setForm} onPreset={(id) => preset.mutate(id)} presetBusy={preset.isPending} disabled={busy} />

      {mapped.length > 0 && job.sampleRows.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold">The first rows, as mapped</h2>
          <div className="overflow-x-auto rounded-card border border-border">
            <Table>
              <TableCaption className="sr-only">The first rows of the file under the fields they are mapped to</TableCaption>
              <TableHeader>
                <TableRow>
                  {mapped.map((f) => (
                    <TableHead key={f}>{IMPORT_FIELD_LABELS[f]}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {job.sampleRows.map((r, i) => (
                  <TableRow key={i}>
                    {mapped.map((f) => (
                      <TableCell key={f} className="max-w-48 truncate">
                        {r[Number(form.columns[f])] ?? ''}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {error && <Alert variant="error"><p>{error}</p></Alert>}

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => check.mutate()} loading={check.isPending} disabled={!mapping || busy}>
          Check file
        </Button>
        {!mapping && <p className="text-xs text-subtle">Choose the title column to check the file.</p>}
      </div>

      <PreviewResults job={job} />

      <div className="space-y-1 rounded-card border border-dashed border-border p-4">
        <Button disabled aria-describedby="import-next">Import</Button>
        <p id="import-next" className="text-xs text-subtle">
          Importing arrives in the next update. For now you can check a file as often as you like; nothing is created.
        </p>
      </div>
    </div>
  );
}
