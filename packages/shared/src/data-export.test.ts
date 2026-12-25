import { describe, expect, it } from 'vitest';
import {
  DATA_EXPORT_KEEP_DAYS,
  DATA_EXPORT_LINK_HOURS,
  EXPORT_CSV_FILES,
  EXPORT_FILES,
  buildExportReadme,
  dataExportFailedEventSchema,
  dataExportFilename,
  exportExpiry,
  isExportStuck,
  linkLifetimeSeconds,
  nextExportAllowedAt,
} from './data-export';

const at = (iso: string) => new Date(iso);
const HOUR = 3_600_000;

describe('export file list', () => {
  it('has unique file names, and unique columns inside each file', () => {
    const names = EXPORT_FILES.map((f) => f.name);
    expect(new Set(names).size).toBe(names.length);
    for (const file of EXPORT_FILES) {
      const columns = file.columns.map((c) => c.name);
      expect(new Set(columns).size, file.name).toBe(columns.length);
    }
  });

  it('never lists a column that could hold a secret', () => {
    for (const file of EXPORT_FILES) {
      for (const column of file.columns) {
        expect(column.name).not.toMatch(/password|hash|secret|token|recovery|session|billing|payment/i);
      }
    }
  });

  it('gives every CSV at least one column and a description for every column', () => {
    expect(EXPORT_CSV_FILES.length).toBeGreaterThan(15);
    for (const file of EXPORT_CSV_FILES) {
      expect(file.columns.length, file.name).toBeGreaterThan(0);
      for (const column of file.columns) expect(column.description.length, column.name).toBeGreaterThan(3);
    }
  });

  it('writes a README that names every file and every column and says what is left out', () => {
    const readme = buildExportReadme({ workspaceName: 'Acme', exportedAt: '2027-01-02T03:04:05.000Z' });
    for (const file of EXPORT_FILES) {
      expect(readme).toContain(file.name);
      for (const column of file.columns) expect(readme).toContain(`${column.name}:`);
    }
    expect(readme).toContain('Acme');
    expect(readme).toContain('Private projects ARE included');
    expect(readme).toMatch(/attachments/i);
  });
});

describe('the daily limit', () => {
  const now = at('2027-03-10T12:00:00Z');

  it('allows a request while fewer than two are in the last 24 hours', () => {
    expect(nextExportAllowedAt([], now)).toBeNull();
    expect(nextExportAllowedAt([at('2027-03-10T09:00:00Z')], now)).toBeNull();
  });

  it('says when the oldest of two stops counting', () => {
    const times = [at('2027-03-10T09:00:00Z'), at('2027-03-09T20:00:00Z')];
    expect(nextExportAllowedAt(times, now)?.toISOString()).toBe('2027-03-10T20:00:00.000Z');
  });

  it('ignores requests older than 24 hours', () => {
    const times = [at('2027-03-10T09:00:00Z'), at('2027-03-09T11:59:00Z')];
    expect(nextExportAllowedAt(times, now)).toBeNull();
  });
});

describe('stuck exports', () => {
  const now = at('2027-03-10T12:00:00Z');
  const row = (status: 'queued' | 'running' | 'done', createdAgo: number, startedAgo: number | null) => ({
    status,
    createdAt: new Date(now.getTime() - createdAgo * HOUR),
    startedAt: startedAgo === null ? null : new Date(now.getTime() - startedAgo * HOUR),
  });

  it('judges a running export from when it started and a queued one from when it was asked for', () => {
    expect(isExportStuck(row('running', 3, 0.5), now)).toBe(false);
    expect(isExportStuck(row('running', 3, 1.5), now)).toBe(true);
    expect(isExportStuck(row('queued', 0.5, null), now)).toBe(false);
    expect(isExportStuck(row('queued', 1.5, null), now)).toBe(true);
  });

  it('is over only after more than an hour, and never for finished exports', () => {
    expect(isExportStuck(row('running', 1, 1), now)).toBe(false);
    expect(isExportStuck(row('done', 50, 50), now)).toBe(false);
  });
});

describe('expiry and links', () => {
  it('expires 7 days after the build', () => {
    expect(exportExpiry(at('2027-03-10T12:00:00Z')).toISOString()).toBe('2027-03-17T12:00:00.000Z');
    expect(DATA_EXPORT_KEEP_DAYS).toBe(7);
  });

  it('gives a link 24 hours, or less when the file expires sooner, never below zero', () => {
    const now = at('2027-03-10T12:00:00Z');
    expect(linkLifetimeSeconds(now, at('2027-03-17T12:00:00Z'))).toBe(DATA_EXPORT_LINK_HOURS * 3600);
    expect(linkLifetimeSeconds(now, at('2027-03-10T14:00:00Z'))).toBe(7200);
    expect(linkLifetimeSeconds(now, at('2027-03-10T11:00:00Z'))).toBe(0);
  });

  it('names the file after the workspace and the day', () => {
    expect(dataExportFilename('acme', at('2027-03-10T23:59:00Z'))).toBe('workhuddle-export-acme-2027-03-10.zip');
  });
});

describe('the failure event', () => {
  const ids = {
    organizationId: '11111111-1111-4111-8111-111111111111',
    exportId: '22222222-2222-4222-8222-222222222222',
  };

  it('accepts the contract payload, with or without a requester', () => {
    const asked = '33333333-3333-4333-8333-333333333333';
    expect(dataExportFailedEventSchema.safeParse({ ...ids, actorId: null, requestedById: asked }).success).toBe(true);
    expect(dataExportFailedEventSchema.safeParse({ ...ids, actorId: null, requestedById: null }).success).toBe(true);
  });

  it('refuses a payload with an actor or without an export', () => {
    expect(
      dataExportFailedEventSchema.safeParse({ ...ids, actorId: ids.exportId, requestedById: null }).success,
    ).toBe(false);
    expect(dataExportFailedEventSchema.safeParse({ organizationId: ids.organizationId }).success).toBe(false);
  });
});
