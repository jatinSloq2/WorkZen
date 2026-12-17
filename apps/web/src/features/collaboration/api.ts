import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPES,
  type ApiResponse,
  type AttachmentDto,
  type AttachmentLinkDto,
  type CommentDto,
  type CommentPageDto,
  type CommentVersionDto,
  type MentionableDto,
  type Paginated,
  type ReactionSummaryDto,
  type RichDoc,
  type SubscriptionDto,
  type TimelineEntryDto,
} from '@work/shared';
import { ApiError, api, queryString } from '@/lib/api-client';

const issueBase = (orgId: string, issueId: string) => `/organizations/${orgId}/issues/${issueId}`;
const enc = encodeURIComponent;

/**
 * Where an attachment is loaded from, for <img> and links. The route checks permission and then
 * sends the browser to a short-lived signed link, so the address itself is not a secret.
 */
export const attachmentContentUrl = (orgId: string, issueId: string, attachmentId: string) =>
  `/api/v1${issueBase(orgId, issueId)}/attachments/${attachmentId}/content`;

/** The extension the server expects for the file's type, added if the name lacks one (a pasted "image"). */
export function uploadName(file: File): string {
  const type = file.type as keyof typeof ATTACHMENT_TYPES;
  const allowed: readonly string[] | undefined = ATTACHMENT_TYPES[type];
  const name = file.name.trim() || 'file';
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  return allowed && !allowed.includes(ext) ? `${name}.${allowed[0]}` : name;
}

/** Same envelope handling as `api`, for a request whose body is a file instead of JSON. */
async function upload(orgId: string, issueId: string, file: File): Promise<AttachmentDto> {
  if (file.size > ATTACHMENT_MAX_BYTES) {
    throw new ApiError(413, 'FILE_TOO_LARGE', `Files can be up to ${ATTACHMENT_MAX_BYTES / (1024 * 1024)} MB`);
  }
  let res: Response;
  try {
    res = await fetch(
      `/api/v1${issueBase(orgId, issueId)}/attachments${queryString({ filename: uploadName(file) })}`,
      {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
        credentials: 'same-origin',
      },
    );
  } catch {
    throw new ApiError(0, 'NETWORK', 'Can’t reach the server. Check your connection and try again.');
  }
  const json = (await res.json().catch(() => null)) as ApiResponse<{ attachment: AttachmentDto }> | null;
  if (!res.ok || !json || !json.success) {
    const failure = json && !json.success ? json : undefined;
    throw new ApiError(res.status, failure?.code, failure?.message ?? 'Could not upload the file.', failure?.errors);
  }
  return json.data.attachment;
}

export const collaborationApi = {
  comments: {
    list: (orgId: string, issueId: string, page: number) =>
      api<CommentPageDto>(`${issueBase(orgId, issueId)}/comments${queryString({ page, pageSize: 20 })}`),
    create: (orgId: string, issueId: string, input: { body: RichDoc; parentId?: string }) =>
      api<{ comment: CommentDto }>(`${issueBase(orgId, issueId)}/comments`, { method: 'POST', body: input }),
    update: (orgId: string, issueId: string, commentId: string, body: RichDoc) =>
      api<{ comment: CommentDto }>(`${issueBase(orgId, issueId)}/comments/${commentId}`, {
        method: 'PATCH',
        body: { body },
      }),
    remove: (orgId: string, issueId: string, commentId: string) =>
      api<{ deleted: true }>(`${issueBase(orgId, issueId)}/comments/${commentId}`, { method: 'DELETE' }),
    history: (orgId: string, issueId: string, commentId: string) =>
      api<{ versions: CommentVersionDto[] }>(`${issueBase(orgId, issueId)}/comments/${commentId}/history`),
    mentionable: (orgId: string, issueId: string, q: string) =>
      api<{ people: MentionableDto[] }>(`${issueBase(orgId, issueId)}/comments/mentionable${queryString({ q })}`),
  },
  reactions: {
    forIssue: (orgId: string, issueId: string) =>
      api<{ reactions: ReactionSummaryDto[] }>(`${issueBase(orgId, issueId)}/reactions`),
    set: (orgId: string, issueId: string, commentId: string | null, emoji: string, on: boolean) =>
      api<{ reactions: ReactionSummaryDto[] }>(
        `${issueBase(orgId, issueId)}${commentId ? `/comments/${commentId}` : ''}/reactions/${enc(emoji)}`,
        { method: on ? 'PUT' : 'DELETE' },
      ),
  },
  subscription: {
    get: (orgId: string, issueId: string) =>
      api<{ subscription: SubscriptionDto }>(`${issueBase(orgId, issueId)}/subscription`),
    set: (orgId: string, issueId: string, on: boolean) =>
      api<{ subscription: SubscriptionDto }>(`${issueBase(orgId, issueId)}/subscription`, {
        method: on ? 'PUT' : 'DELETE',
      }),
  },
  timeline: (orgId: string, issueId: string, page: number, kinds?: string[]) =>
    api<Paginated<TimelineEntryDto>>(
      `${issueBase(orgId, issueId)}/timeline${queryString({ page, pageSize: 30, kinds: kinds?.join(',') })}`,
    ),
  attachments: {
    list: (orgId: string, issueId: string) =>
      api<{ attachments: AttachmentDto[] }>(`${issueBase(orgId, issueId)}/attachments`),
    upload,
    link: (orgId: string, issueId: string, id: string) =>
      api<{ link: AttachmentLinkDto }>(`${issueBase(orgId, issueId)}/attachments/${id}/link`),
    remove: (orgId: string, issueId: string, id: string) =>
      api<{ deleted: true }>(`${issueBase(orgId, issueId)}/attachments/${id}`, { method: 'DELETE' }),
  },
};
