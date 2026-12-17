'use client';

import * as React from 'react';
import { useMutation } from '@tanstack/react-query';
import { Download, File as FileIcon, FileImage, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { ATTACHMENTS_PER_ISSUE, ATTACHMENT_MAX_BYTES, type AttachmentDto, type IssueDetailDto } from '@work/shared';
import { Button } from '@/components/ui/button';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';
import { attachmentContentUrl, collaborationApi } from './api';
import { useAttachments, useCollabRefresh } from './hooks';

const size = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

const ACCEPT =
  'image/png,image/jpeg,image/gif,image/webp,application/pdf,text/plain,text/csv,application/zip,.docx,.xlsx,.pptx';

/** Files on the issue. Opening one asks the server for a short-lived link, after its permission check. */
export function AttachmentsSection({ issue }: { issue: IssueDetailDto }) {
  const { organization, can } = useOrg();
  const refresh = useCollabRefresh(organization.id, issue.id);
  const query = useAttachments(organization.id, issue.id);
  const input = React.useRef<HTMLInputElement>(null);
  const [deleting, setDeleting] = React.useState<AttachmentDto | null>(null);
  const canUpload = can('attachments.upload') && !issue.mergedInto;
  const files = query.data ?? [];

  const upload = useMutation({
    mutationFn: async (picked: File[]) => {
      // One at a time, so a failure names the file that failed and the rest still go.
      for (const file of picked) {
        try {
          await collaborationApi.attachments.upload(organization.id, issue.id, file);
        } catch (err) {
          toast.error(`${file.name}: ${err instanceof ApiError ? err.message : 'could not upload'}`);
        }
      }
    },
    onSettled: refresh,
  });

  return (
    <div className="space-y-4">
      {canUpload && (
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={input}
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-label="Choose files to attach"
            onChange={(e) => {
              const picked = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (picked.length > 0) upload.mutate(picked);
            }}
          />
          <Button type="button" variant="secondary" size="sm" loading={upload.isPending} onClick={() => input.current?.click()}>
            <Upload className="size-4" aria-hidden /> Attach files
          </Button>
          <p className="text-xs text-muted-foreground">
            Up to {ATTACHMENT_MAX_BYTES / (1024 * 1024)} MB each, {ATTACHMENTS_PER_ISSUE} per issue. Images, PDF, text, CSV, Office and zip files.
          </p>
        </div>
      )}

      {query.isPending ? (
        <div className="space-y-2" role="status" aria-label="Loading files">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : query.isError ? (
        <div role="alert" className="space-y-2 rounded-input border border-danger/50 bg-danger/10 p-3 text-[13px]">
          <p>Could not load the files.</p>
          <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      ) : files.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-muted-foreground">No files attached.</p>
      ) : (
        <ul className="divide-y divide-divider rounded-input border border-border" aria-label="Attached files">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-3 px-3 py-2">
              {f.isImage ? (
                <FileImage className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              ) : (
                <FileIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              )}
              <div className="min-w-0 flex-1">
                <a
                  href={attachmentContentUrl(organization.id, issue.id, f.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block truncate text-[13px] font-semibold underline-offset-2 hover:underline"
                >
                  {f.filename}
                </a>
                <p className="text-xs text-muted-foreground">
                  {size(f.size)} · {f.uploadedBy?.name ?? 'Removed member'} ·{' '}
                  <time dateTime={f.createdAt}>{formatDateTime(f.createdAt, organization.timezone)}</time>
                </p>
              </div>
              <Button asChild variant="ghost" size="icon-sm">
                <a
                  href={attachmentContentUrl(organization.id, issue.id, f.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${f.filename}`}
                >
                  <Download className="size-4" aria-hidden />
                </a>
              </Button>
              {f.canDelete && (
                <Button
                  type="button"
                  variant="destructive-ghost"
                  size="icon-sm"
                  aria-label={`Remove ${f.filename}`}
                  onClick={() => setDeleting(f)}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmationDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Remove this file?"
        description={`${deleting?.filename ?? 'The file'} will no longer be listed on this issue. Pictures that use it in comments stop loading.`}
        confirmLabel="Remove file"
        onConfirm={async () => {
          if (!deleting) return;
          await collaborationApi.attachments.remove(organization.id, issue.id, deleting.id);
          refresh();
          setDeleting(null);
        }}
      />
    </div>
  );
}
