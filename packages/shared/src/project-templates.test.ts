import { describe, expect, it } from 'vitest';
import {
  MAX_PROJECT_TEMPLATE_ISSUE_TEMPLATES,
  createProjectFromTemplateSchema,
  createProjectTemplateFromProjectSchema,
  createProjectTemplateSchema,
} from './project-templates';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('project template body', () => {
  it('fills in the defaults for a bare name', () => {
    const out = createProjectTemplateSchema.parse({ name: ' Website ' });
    expect(out).toMatchObject({
      name: 'Website',
      visibility: 'public',
      reviewRequired: true,
      testingRequired: true,
      milestones: [],
      fieldIds: [],
      issueTemplateIds: [],
    });
  });

  it('refuses more than 20 issue templates and repeated ids', () => {
    const many = Array.from({ length: MAX_PROJECT_TEMPLATE_ISSUE_TEMPLATES + 1 }, (_, i) => id(i));
    expect(createProjectTemplateSchema.safeParse({ name: 'A', issueTemplateIds: many }).success).toBe(
      false,
    );
    expect(
      createProjectTemplateSchema.safeParse({ name: 'A', issueTemplateIds: [id(1), id(1)] }).success,
    ).toBe(false);
    expect(
      createProjectTemplateSchema.safeParse({
        name: 'A',
        issueTemplateIds: many.slice(0, MAX_PROJECT_TEMPLATE_ISSUE_TEMPLATES),
      }).success,
    ).toBe(true);
  });

  it('takes whole-day milestone offsets or none', () => {
    const ok = createProjectTemplateSchema.parse({
      name: 'A',
      milestones: [{ name: 'Kick-off', dueOffsetDays: 0 }, { name: 'Later' }],
    });
    expect(ok.milestones.map((m) => m.dueOffsetDays)).toEqual([0, null]);
    expect(
      createProjectTemplateSchema.safeParse({
        name: 'A',
        milestones: [{ name: 'Half', dueOffsetDays: 1.5 }],
      }).success,
    ).toBe(false);
  });
});

describe('save a project as a template', () => {
  it('needs a name and a project id', () => {
    expect(createProjectTemplateFromProjectSchema.safeParse({ name: 'A' }).success).toBe(false);
    expect(
      createProjectTemplateFromProjectSchema.parse({ name: 'A', projectId: id(1) }).issueTemplateIds,
    ).toEqual([]);
  });
});

describe('create a project from a template', () => {
  const base = { key: 'web', name: 'Website', startDate: '2027-01-04' };
  it('needs a start date and upper-cases the key', () => {
    expect(createProjectFromTemplateSchema.parse(base).key).toBe('WEB');
    expect(createProjectFromTemplateSchema.safeParse({ ...base, startDate: undefined }).success).toBe(
      false,
    );
  });
  it('refuses a target date before the start', () => {
    expect(
      createProjectFromTemplateSchema.safeParse({ ...base, targetDate: '2027-01-01' }).success,
    ).toBe(false);
  });
});
