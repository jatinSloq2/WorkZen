import type { IssueCustomValueDto } from '@work/shared';

/** Read-only display of one stored value. */
export function FieldValue({
  type,
  stored,
}: {
  type: string;
  stored: IssueCustomValueDto | undefined;
}) {
  if (!stored) return <span className="text-muted-foreground">—</span>;
  if (type === 'link' && typeof stored.value === 'string' && /^https?:\/\//i.test(stored.value)) {
    return (
      <a
        href={stored.value}
        target="_blank"
        rel="noopener noreferrer"
        className="break-all text-primary underline-offset-2 hover:underline"
      >
        {stored.label}
      </a>
    );
  }
  return <span className="break-words">{stored.label}</span>;
}
