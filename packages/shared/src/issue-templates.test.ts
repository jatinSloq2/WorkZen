import { describe, expect, it } from 'vitest';
import {
  MAX_TEMPLATE_ISSUES,
  countNodes,
  descriptionText,
  expandDoc,
  expandVariables,
  isoWeekLabel,
  issueTemplateBodySchema,
  monthLabel,
  shiftDate,
  templateVariables,
  useIssueTemplateSchema,
} from './issue-templates';

const values = {
  date: '2026-12-14',
  week: '2026-W51',
  month: 'December 2026',
  project: 'Website',
  creator: 'Ada Lovelace',
};

const leaf = (title: string) => ({ title, children: [] as unknown[] });
const base = { name: 'Weekly report', title: 'Report {{week}}' };

describe('variables', () => {
  it('fills every whitelisted variable', () => {
    expect(expandVariables('{{date}}', values)).toBe('2026-12-14');
    expect(expandVariables('{{week}}', values)).toBe('2026-W51');
    expect(expandVariables('{{month}}', values)).toBe('December 2026');
    expect(expandVariables('{{project}}', values)).toBe('Website');
    expect(expandVariables('{{creator}}', values)).toBe('Ada Lovelace');
    expect(expandVariables('{{ date }} and {{date}}', values)).toBe('2026-12-14 and 2026-12-14');
  });

  it('leaves unknown names exactly as typed and never evaluates anything', () => {
    for (const text of [
      '{{unknown}}',
      '{{Date}}',
      '{{constructor}}',
      '{{__proto__}}',
      '{{toString}}',
      '{{1+1}}',
      '{{date.x}}',
      '{{}}',
      '{date}',
    ]) {
      expect(expandVariables(text, values)).toBe(text);
    }
  });

  it('does not read an inserted value again or treat it as a replacement pattern', () => {
    const tricky = { ...values, project: '{{creator}} $& $1' };
    expect(expandVariables('{{project}}', tricky)).toBe('{{creator}} $& $1');
  });

  it('fills the text nodes of a document and keeps its structure and marks', () => {
    const doc = {
      type: 'doc' as const,
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Week {{week}} for ' },
            { type: 'text', text: '{{project}}', marks: [{ type: 'bold' as const }] },
          ],
        },
      ],
    };
    const out = expandDoc(doc, values);
    expect(out.content[0]!.content![0]!.text).toBe('Week 2026-W51 for ');
    expect(out.content[0]!.content![1]).toMatchObject({
      text: 'Website',
      marks: [{ type: 'bold' }],
    });
    expect(doc.content[0]!.content![1]!.text).toBe('{{project}}');
    expect(descriptionText(doc, values)).toBe('Week 2026-W51 for Website');
    expect(descriptionText(null, values)).toBeNull();
  });

  it('works out dates in the organization time zone', () => {
    // Sunday 23:00 in UTC is already Monday 04:30 in Kolkata.
    const now = new Date('2026-12-13T23:00:00.000Z');
    const utc = templateVariables({ timezone: 'UTC', now, projectName: 'P', creatorName: 'C' });
    const ist = templateVariables({
      timezone: 'Asia/Kolkata',
      now,
      projectName: 'P',
      creatorName: 'C',
    });
    expect(utc.date).toBe('2026-12-13');
    expect(utc.week).toBe('2026-W50');
    expect(ist.date).toBe('2026-12-14');
    expect(ist.week).toBe('2026-W51');
    expect(ist.month).toBe('December 2026');
    expect(ist.project).toBe('P');
    expect(ist.creator).toBe('C');
  });

  it('numbers ISO weeks across the year boundary', () => {
    expect(isoWeekLabel('2026-12-28')).toBe('2026-W53');
    expect(isoWeekLabel('2027-01-03')).toBe('2026-W53');
    expect(isoWeekLabel('2027-01-04')).toBe('2027-W01');
    expect(isoWeekLabel('2024-12-30')).toBe('2025-W01');
    expect(isoWeekLabel('2026-01-01')).toBe('2026-W01');
    expect(monthLabel('2027-01-31')).toBe('January 2027');
  });

  it('moves dates by whole days across month and year ends', () => {
    expect(shiftDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDate('2028-02-28', 1)).toBe('2028-02-29');
    expect(shiftDate('2026-12-14', 0)).toBe('2026-12-14');
  });
});

describe('template schema', () => {
  it('accepts a minimal template and fills the defaults', () => {
    const out = issueTemplateBodySchema.parse(base);
    expect(out).toMatchObject({
      scope: 'organization',
      projectIds: [],
      priority: 'medium',
      description: null,
      estimateHours: null,
      dueInDays: null,
      labelIds: [],
      customFields: {},
      children: [],
    });
  });

  it('accepts three levels and refuses a fourth', () => {
    const three = { ...base, children: [{ title: 'Child', children: [leaf('Grandchild')] }] };
    expect(issueTemplateBodySchema.safeParse(three).success).toBe(true);
    const four = {
      ...base,
      children: [{ title: 'Child', children: [{ title: 'Grandchild', children: [leaf('Deep')] }] }],
    };
    const res = issueTemplateBodySchema.safeParse(four);
    expect(res.success).toBe(false);
    if (!res.success) expect(res.error.issues[0]!.message).toMatch(/3 levels deep/);
  });

  it('allows exactly 30 issues and refuses 31', () => {
    const many = (n: number) => ({
      ...base,
      children: Array.from({ length: n }, (_, i) => leaf(`Task ${i + 1}`)),
    });
    const ok = issueTemplateBodySchema.parse(many(MAX_TEMPLATE_ISSUES - 1));
    expect(1 + countNodes(ok.children)).toBe(30);
    const res = issueTemplateBodySchema.safeParse(many(MAX_TEMPLATE_ISSUES));
    expect(res.success).toBe(false);
    if (!res.success) expect(res.error.issues[0]!.message).toMatch(/at most 30 issues/);
  });

  it('counts a tree across levels when checking the size', () => {
    const wide = {
      ...base,
      children: Array.from({ length: 10 }, (_, i) => ({
        title: `Group ${i + 1}`,
        children: [leaf('One'), leaf('Two')],
      })),
    };
    // 1 root + 10 groups + 20 leaves = 31.
    expect(issueTemplateBodySchema.safeParse(wide).success).toBe(false);
    wide.children.pop();
    expect(issueTemplateBodySchema.safeParse(wide).success).toBe(true);
  });

  it('needs a project when limited to projects, and drops projects when organization-wide', () => {
    expect(issueTemplateBodySchema.safeParse({ ...base, scope: 'projects' }).success).toBe(false);
    const id = '6f1c0f55-7a7a-4d0e-9d56-3d9c8c7f3c11';
    expect(
      issueTemplateBodySchema.parse({ ...base, scope: 'projects', projectIds: [id, id] }).projectIds,
    ).toEqual([id]);
    expect(
      issueTemplateBodySchema.parse({ ...base, scope: 'organization', projectIds: [id] }).projectIds,
    ).toEqual([]);
  });

  it('checks the numeric fields', () => {
    expect(issueTemplateBodySchema.safeParse({ ...base, dueInDays: -1 }).success).toBe(false);
    expect(issueTemplateBodySchema.safeParse({ ...base, dueInDays: 1.5 }).success).toBe(false);
    expect(issueTemplateBodySchema.safeParse({ ...base, dueInDays: 366 }).success).toBe(false);
    expect(issueTemplateBodySchema.safeParse({ ...base, dueInDays: 0 }).success).toBe(true);
    expect(issueTemplateBodySchema.safeParse({ ...base, estimateHours: 1.234 }).success).toBe(false);
    expect(issueTemplateBodySchema.safeParse({ ...base, name: '   ' }).success).toBe(false);
  });

  it('sanitizes a rich-text description and treats an empty one as none', () => {
    const dirty = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Hi', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
            { type: 'mention', attrs: { memberId: '6f1c0f55-7a7a-4d0e-9d56-3d9c8c7f3c11', label: 'Eve' } },
          ],
        },
        { type: 'script', content: [{ type: 'text', text: 'kept as text' }] },
        { type: 'image', attrs: { attachmentId: 'a' } },
      ],
    };
    const out = issueTemplateBodySchema.parse({ ...base, description: dirty });
    const json = JSON.stringify(out.description);
    expect(json).not.toContain('javascript');
    expect(json).not.toContain('"script"');
    expect(json).not.toContain('"image"');
    expect(json).not.toContain('"mention"');
    expect(json).toContain('@Eve');
    expect(
      issueTemplateBodySchema.parse({
        ...base,
        description: { type: 'doc', content: [{ type: 'paragraph' }] },
      }).description,
    ).toBeNull();
    expect(issueTemplateBodySchema.safeParse({ ...base, description: 'plain' }).success).toBe(false);
  });

  it('keeps the variables in patterns as typed', () => {
    const out = issueTemplateBodySchema.parse({ ...base, title: '{{month}} close {{nope}}' });
    expect(out.title).toBe('{{month}} close {{nope}}');
  });
});

describe('use schema', () => {
  it('needs a project and nothing else', () => {
    expect(useIssueTemplateSchema.safeParse({}).success).toBe(false);
    expect(
      useIssueTemplateSchema.safeParse({ projectId: '6f1c0f55-7a7a-4d0e-9d56-3d9c8c7f3c11' }).success,
    ).toBe(true);
  });
});
