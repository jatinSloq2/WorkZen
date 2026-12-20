import { describe, expect, it } from 'vitest';
import {
  PLATFORM_REASON_MAX,
  PLATFORM_REASON_MIN,
  platformAuditQuerySchema,
  platformOrgListQuerySchema,
  platformReasonBodySchema,
} from './platform-admin';

describe('the reason', () => {
  it('needs 10 to 300 characters after trimming', () => {
    expect(platformReasonBodySchema.safeParse({}).success).toBe(false);
    expect(platformReasonBodySchema.safeParse({ reason: '   short   ' }).success).toBe(false);
    expect(platformReasonBodySchema.safeParse({ reason: 'x'.repeat(PLATFORM_REASON_MIN - 1) }).success).toBe(false);
    expect(platformReasonBodySchema.safeParse({ reason: 'x'.repeat(PLATFORM_REASON_MIN) }).success).toBe(true);
    expect(platformReasonBodySchema.safeParse({ reason: 'x'.repeat(PLATFORM_REASON_MAX) }).success).toBe(true);
    expect(platformReasonBodySchema.safeParse({ reason: 'x'.repeat(PLATFORM_REASON_MAX + 1) }).success).toBe(false);
  });

  it('trims, and refuses other fields', () => {
    expect(platformReasonBodySchema.parse({ reason: '  Unpaid invoice 3 months  ' }).reason).toBe('Unpaid invoice 3 months');
    expect(platformReasonBodySchema.safeParse({ reason: 'Unpaid invoice', extra: 1 }).success).toBe(false);
  });
});

describe('the list queries', () => {
  it('default to the first page of 25', () => {
    expect(platformOrgListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 25 });
    expect(platformAuditQuerySchema.parse({})).toEqual({ page: 1, pageSize: 25 });
  });

  it('read a status filter and a search, and refuse anything else', () => {
    expect(platformOrgListQuerySchema.parse({ q: ' acme ', status: 'suspended', page: '2' })).toMatchObject({
      q: 'acme',
      status: 'suspended',
      page: 2,
    });
    expect(platformOrgListQuerySchema.safeParse({ status: 'deleted' }).success).toBe(false);
    expect(platformOrgListQuerySchema.safeParse({ pageSize: '101' }).success).toBe(false);
    expect(platformOrgListQuerySchema.safeParse({ sort: 'issues' }).success).toBe(false);
  });
});
