import { describe, expect, it } from 'vitest';
import {
  createCustomFieldSchema,
  customFilter,
  isSelectType,
  parseCustomFieldValue,
  updateCustomFieldSchema,
} from './custom-fields';

const opts = new Set([
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
]);
const [A, B] = [...opts] as [string, string];

describe('parseCustomFieldValue', () => {
  it('treats null and empty values as "no value"', () => {
    expect(parseCustomFieldValue('text', null)).toEqual({ ok: true, value: null });
    expect(parseCustomFieldValue('text', '   ')).toEqual({ ok: true, value: null });
    expect(parseCustomFieldValue('link', '')).toEqual({ ok: true, value: null });
    expect(parseCustomFieldValue('multi_select', [], opts)).toEqual({ ok: true, value: null });
  });

  it('trims text and checks length', () => {
    expect(parseCustomFieldValue('text', ' hi ')).toEqual({ ok: true, value: 'hi' });
    expect(parseCustomFieldValue('text', 5).ok).toBe(false);
    expect(parseCustomFieldValue('text', 'x'.repeat(2001)).ok).toBe(false);
  });

  it('accepts only http and https links', () => {
    expect(parseCustomFieldValue('link', 'https://example.com/a').ok).toBe(true);
    expect(parseCustomFieldValue('link', 'javascript:alert(1)').ok).toBe(false);
    expect(parseCustomFieldValue('link', 'example.com').ok).toBe(false);
  });

  it('checks numbers', () => {
    expect(parseCustomFieldValue('number', 3.25)).toEqual({ ok: true, value: 3.25 });
    expect(parseCustomFieldValue('number', '3').ok).toBe(false);
    expect(parseCustomFieldValue('number', NaN).ok).toBe(false);
    expect(parseCustomFieldValue('number', 1.23456).ok).toBe(false);
    expect(parseCustomFieldValue('number', 1e12).ok).toBe(false);
  });

  it('checks dates, checkboxes and people', () => {
    expect(parseCustomFieldValue('date', '2026-02-28').ok).toBe(true);
    expect(parseCustomFieldValue('date', '2026-02-30').ok).toBe(false);
    expect(parseCustomFieldValue('checkbox', false)).toEqual({ ok: true, value: false });
    expect(parseCustomFieldValue('checkbox', 'yes').ok).toBe(false);
    expect(parseCustomFieldValue('person', A).ok).toBe(true);
    expect(parseCustomFieldValue('person', 'nobody').ok).toBe(false);
  });

  it('checks select values against the options', () => {
    expect(parseCustomFieldValue('single_select', A, opts)).toEqual({ ok: true, value: A });
    expect(parseCustomFieldValue('single_select', 'x', opts).ok).toBe(false);
    expect(parseCustomFieldValue('multi_select', [A, B, A], opts)).toEqual({
      ok: true,
      value: [A, B],
    });
    expect(parseCustomFieldValue('multi_select', [A, 'x'], opts).ok).toBe(false);
    expect(parseCustomFieldValue('multi_select', A, opts).ok).toBe(false);
  });
});

describe('createCustomFieldSchema', () => {
  it('applies defaults', () => {
    const r = createCustomFieldSchema.parse({ name: 'Customer', type: 'text' });
    expect(r).toMatchObject({
      required: false,
      scope: 'organization',
      projectIds: [],
      options: [],
    });
  });

  it('needs options for selects and none for other types', () => {
    expect(createCustomFieldSchema.safeParse({ name: 'A', type: 'single_select' }).success).toBe(
      false,
    );
    expect(
      createCustomFieldSchema.safeParse({ name: 'A', type: 'single_select', options: ['x', 'X'] })
        .success,
    ).toBe(false);
    expect(
      createCustomFieldSchema.safeParse({ name: 'A', type: 'text', options: ['x'] }).success,
    ).toBe(false);
    expect(
      createCustomFieldSchema.safeParse({ name: 'A', type: 'multi_select', options: ['x', 'y'] })
        .success,
    ).toBe(true);
  });

  it('needs projects for a project scope and refuses a required checkbox', () => {
    expect(
      createCustomFieldSchema.safeParse({ name: 'A', type: 'text', scope: 'projects' }).success,
    ).toBe(false);
    expect(
      createCustomFieldSchema.safeParse({ name: 'A', type: 'checkbox', required: true }).success,
    ).toBe(false);
  });
});

describe('updateCustomFieldSchema', () => {
  it('needs at least one change and distinct option labels', () => {
    expect(updateCustomFieldSchema.safeParse({}).success).toBe(false);
    expect(updateCustomFieldSchema.safeParse({ name: 'New' }).success).toBe(true);
    expect(
      updateCustomFieldSchema.safeParse({ options: [{ label: 'a' }, { label: 'A' }] }).success,
    ).toBe(false);
  });
});

describe('helpers', () => {
  it('builds a filter and knows select types', () => {
    expect(customFilter('abc', 'gte:5')).toBe('abc:gte:5');
    expect(isSelectType('single_select')).toBe(true);
    expect(isSelectType('text')).toBe(false);
  });
});
