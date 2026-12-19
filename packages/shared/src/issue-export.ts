import { z } from 'zod';
import { issueListQuerySchema } from './issues';

/** The most rows one export writes. A longer result is cut, and the response says so. */
export const ISSUE_EXPORT_MAX_ROWS = 100_000;

/**
 * Phase 12B-1. The export takes the issue list's own filter parameters, with the same meaning,
 * minus paging and sorting (an export is one file in a fixed order). Strict on purpose: a
 * parameter this export does not apply is refused instead of silently ignored, so a file can
 * never be wider than the filter the person thought they set.
 */
export const issueExportQuerySchema = issueListQuerySchema
  .pick({
    q: true,
    projectId: true,
    statusId: true,
    category: true,
    typeId: true,
    priority: true,
    assignee: true,
    reporter: true,
    labelId: true,
    state: true,
    overdue: true,
    topLevel: true,
    parentId: true,
    epicId: true,
    cf: true,
  })
  .strict();

export type IssueExportQuery = z.infer<typeof issueExportQuerySchema>;
