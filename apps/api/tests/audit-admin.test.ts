import { beforeEach, describe, expect, it } from 'vitest';
import { AUDIT_EXPORT_MAX_ROWS } from '@work/shared';
import { purgeExpiredAuditEntries } from '../src/jobs/audit-retention';
import { prisma } from '../src/lib/prisma';
import { exportLimits } from '../src/modules/audit/audit.export';
import { addMember, createOrg, resetDatabase, signedInClient } from './helpers';

beforeEach(resetDatabase);

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio');
  const admin = await addMember(owner, org.id, 'admin@example.com', 'admin', 'Adam Admin');
  const manager = await addMember(owner, org.id, 'manager@example.com', 'manager', 'Mia Manager');
  const employee = await addMember(owner, org.id, 'emp@example.com', 'employee', 'Eli Employee');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  const ownerUser = await prisma.user.findUniqueOrThrow({ where: { email: 'owner@example.com' } });
  return { owner, org, admin, manager, employee, viewer, ownerUserId: ownerUser.id };
}
type S = Awaited<ReturnType<typeof setup>>;
const base = (s: S) => `/organizations/${s.org.id}`;

/** A small CSV reader: quoted cells, doubled quotes, line breaks inside quotes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const body = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && body[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const csvOf = async (s: S, query = '') => {
  const res = await s.owner.get(`${base(s)}/activity/export${query}`).buffer(true).parse((r, cb) => {
    let data = '';
    r.setEncoding('utf8');
    r.on('data', (c) => (data += c));
    r.on('end', () => cb(null, data));
  });
  return { res, text: res.body as unknown as string };
};

async function seedEntries(s: S) {
  await prisma.activityLog.deleteMany({ where: { organizationId: s.org.id } });
  const adminUser = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@example.com' } });
  const rows = [
    { action: 'issue.created', resourceType: 'issue', actorId: s.ownerUserId, at: '2027-01-10T12:00:00Z' },
    { action: 'issue.updated', resourceType: 'issue', actorId: s.ownerUserId, at: '2027-01-20T08:00:00Z' },
    { action: 'team.created', resourceType: 'team', actorId: adminUser.id, at: '2027-02-01T00:00:00Z' },
    { action: 'team.updated', resourceType: 'team', actorId: adminUser.id, at: '2027-02-15T23:59:59Z' },
    { action: 'project.created', resourceType: 'project', actorId: null, at: '2027-03-05T10:00:00Z' },
  ];
  for (const r of rows) {
    await prisma.activityLog.create({
      data: {
        organizationId: s.org.id,
        actorId: r.actorId,
        action: r.action,
        resourceType: r.resourceType,
        createdAt: new Date(r.at),
      },
    });
  }
  return { adminUserId: adminUser.id };
}

describe('access', () => {
  it('lets owners and admins read, export and manage retention, and nobody else', async () => {
    const s = await setup();
    for (const who of [s.owner, s.admin.client]) {
      expect((await who.get(`${base(s)}/activity`)).status).toBe(200);
      expect((await who.get(`${base(s)}/activity/export`)).status).toBe(200);
      expect((await who.get(`${base(s)}/activity/retention`)).status).toBe(200);
      expect((await who.put(`${base(s)}/activity/retention`, { days: null })).status).toBe(200);
    }
    for (const who of [s.manager.client, s.employee.client, s.viewer.client]) {
      expect((await who.get(`${base(s)}/activity`)).status).toBe(403);
      expect((await who.get(`${base(s)}/activity/export`)).status).toBe(403);
      expect((await who.get(`${base(s)}/activity/retention`)).status).toBe(403);
      expect((await who.put(`${base(s)}/activity/retention`, { days: 400 })).status).toBe(403);
    }
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: s.org.id } })).auditRetentionDays).toBeNull();
  });

  it('needs a signed-in person', async () => {
    const s = await setup();
    const { client } = await import('./helpers');
    const anon = client();
    expect((await anon.get(`${base(s)}/activity/export`)).status).toBe(401);
    expect((await anon.get(`${base(s)}/activity/retention`)).status).toBe(401);
  });

  it('answers 404 to another workspace’s owner on every audit endpoint', async () => {
    const s = await setup();
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    const theirs = await createOrg(stranger, 'Other Co');
    for (const path of ['/activity', '/activity/export', '/activity/retention']) {
      expect((await stranger.get(`${base(s)}${path}`)).status).toBe(404);
    }
    expect((await stranger.put(`${base(s)}/activity/retention`, { days: 400 })).status).toBe(404);
    // Their own workspace is theirs alone.
    expect((await stranger.get(`/organizations/${theirs.id}/activity/retention`)).status).toBe(200);
    expect(
      (await prisma.organization.findUniqueOrThrow({ where: { id: s.org.id } })).auditRetentionDays,
    ).toBeNull();
  });
});

describe('the audit screen’s filters', () => {
  const ids = (res: { body: { data: { items: { action: string }[] } } }) =>
    res.body.data.items.map((i) => i.action);

  it('filters by date range, inclusive of both days, in the workspace time zone', async () => {
    const s = await setup();
    await seedEntries(s);
    const q = (query: string) => s.owner.get(`${base(s)}/activity?${query}`).expect(200);

    expect(ids(await q('from=2027-02-01&to=2027-02-15'))).toEqual(['team.updated', 'team.created']);
    expect(ids(await q('from=2027-01-20&to=2027-01-20'))).toEqual(['issue.updated']);
    expect(ids(await q('to=2027-01-31'))).toEqual(['issue.updated', 'issue.created']);
    expect(ids(await q('from=2027-03-01'))).toEqual(['project.created']);
    expect((await q('from=2028-01-01')).body.data.total).toBe(0);
  });

  it('filters by actor, action and resource type, alone and together', async () => {
    const s = await setup();
    const { adminUserId } = await seedEntries(s);
    const q = (query: string) => s.owner.get(`${base(s)}/activity?${query}`).expect(200);

    expect((await q(`actorId=${adminUserId}`)).body.data.total).toBe(2);
    expect((await q(`actorId=${s.ownerUserId}`)).body.data.total).toBe(2);
    expect(ids(await q('action=project.created'))).toEqual(['project.created']);
    expect((await q('resourceType=issue')).body.data.total).toBe(2);
    expect(ids(await q(`resourceType=team&actorId=${adminUserId}&from=2027-02-10`))).toEqual([
      'team.updated',
    ]);
    expect((await q('resourceType=team&action=issue.created')).body.data.total).toBe(0);
  });

  it('pages, newest first, and rejects bad filters', async () => {
    const s = await setup();
    await seedEntries(s);
    const page = await s.owner.get(`${base(s)}/activity?pageSize=2&page=2`).expect(200);
    expect(page.body.data).toMatchObject({ page: 2, pageSize: 2, total: 5 });
    expect(ids(page)).toEqual(['team.created', 'issue.updated']);

    for (const bad of ['from=nope', 'from=2027-03-01&to=2027-01-01', 'resourceType=zzz', 'actorId=1']) {
      expect((await s.owner.get(`${base(s)}/activity?${bad}`)).status).toBe(422);
    }
  });

  it('only ever shows this workspace’s entries', async () => {
    const s = await setup();
    await seedEntries(s);
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    const theirs = await createOrg(stranger, 'Other Co');
    await prisma.activityLog.create({
      data: { organizationId: theirs.id, action: 'issue.created', resourceType: 'issue' },
    });
    const res = await s.owner.get(`${base(s)}/activity?action=issue.created`).expect(200);
    expect(res.body.data.total).toBe(1);
  });

  it('has a label for ownership transfers', async () => {
    const { ACTIVITY_ACTIONS } = await import('@work/shared');
    expect(ACTIVITY_ACTIONS['ownership.transferred']).toBeTruthy();
  });
});

describe('export', () => {
  it('streams a CSV of the filtered range as a download', async () => {
    const s = await setup();
    await seedEntries(s);
    const { res, text } = await csvOf(s, '?from=2027-02-01&to=2027-03-31');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="audit-log-.*\.csv"$/);
    expect(res.headers['x-export-truncated']).toBe('false');
    expect(res.headers['x-export-rows']).toBe('3');
    expect(text.startsWith('\uFEFF')).toBe(true);

    const rows = parseCsv(text);
    expect(rows[0]).toEqual([
      'Time (UTC)', 'Actor', 'Actor ID', 'Action', 'What happened', 'Resource type', 'Resource ID', 'Details',
    ]);
    expect(rows.slice(1).map((r) => r[3])).toEqual(['project.created', 'team.updated', 'team.created']);
    expect(rows[1]![0]).toBe('2027-03-05T10:00:00.000Z');
    expect(rows[3]![1]).toBe('Adam Admin');
    expect(rows[3]![4]).toBe('Created a team');
  });

  it('exports everything when no filter is given, and honours every filter', async () => {
    const s = await setup();
    const { adminUserId } = await seedEntries(s);
    expect(parseCsv((await csvOf(s)).text)).toHaveLength(6);
    const filtered = parseCsv((await csvOf(s, `?actorId=${adminUserId}&resourceType=team`)).text);
    expect(filtered).toHaveLength(3);
    expect((await s.owner.get(`${base(s)}/activity/export?from=bad`)).status).toBe(422);
  });

  it('cannot run a formula in a spreadsheet', async () => {
    const s = await setup();
    await seedEntries(s);
    await prisma.user.update({ where: { email: 'admin@example.com' }, data: { name: "=HYPERLINK(\"http://evil\",\"x\")" } });
    const evil = [
      '=cmd|\' /C calc\'!A0',
      '+1+1',
      '-2+3',
      '@SUM(1,1)',
      '\t=1',
      'normal, with "quotes"',
    ];
    await prisma.activityLog.create({
      data: {
        organizationId: s.org.id,
        action: '=SUM(1)',
        resourceType: '@evil',
        resourceId: null,
        actorId: s.ownerUserId,
        metadata: { name: evil[0], note: evil[3] },
        createdAt: new Date('2027-04-01T00:00:00Z'),
      },
    });
    const rows = parseCsv((await csvOf(s)).text);
    expect(rows.length).toBeGreaterThan(5);
    for (const row of rows.slice(1)) {
      for (const cell of row) expect(cell).not.toMatch(/^[=+\-@\t\r]/);
    }
    const adminRow = rows.find((r) => r[2] !== '' && (r[1] ?? '').includes('HYPERLINK'));
    expect(adminRow).toBeDefined();
    expect(adminRow?.[1]?.startsWith("'=")).toBe(true);
    const evilRow = rows.find((r) => (r[3] ?? '').includes('SUM(1)'));
    expect(evilRow).toBeDefined();
    expect(evilRow?.[3]).toBe("'=SUM(1)");
    expect(evilRow?.[5]).toBe("'@evil");
  });

  it('logs itself, and the file does not contain its own record', async () => {
    const s = await setup();
    await seedEntries(s);
    const { text } = await csvOf(s, '?resourceType=issue');
    expect(text).not.toContain('audit.exported');
    const entry = await prisma.activityLog.findFirstOrThrow({
      where: { organizationId: s.org.id, action: 'audit.exported' },
    });
    expect(entry.actorId).toBe(s.ownerUserId);
    expect(entry.metadata).toMatchObject({ rows: 2, truncated: false, filters: { resourceType: 'issue' } });
    // A second export now includes the first one's record.
    const again = await csvOf(s);
    expect(again.text).toContain('audit.exported');
  });

  it('stops at the cap and says so, in a header and in the file', async () => {
    expect(AUDIT_EXPORT_MAX_ROWS).toBe(100_000);
    expect(exportLimits.maxRows).toBe(100_000);
    const s = await setup();
    await seedEntries(s);
    exportLimits.maxRows = 3;
    try {
      const { res, text } = await csvOf(s);
      expect(res.headers['x-export-truncated']).toBe('true');
      expect(res.headers['x-export-rows']).toBe('3');
      expect(res.headers['x-export-total']).toBe('5');
      const rows = parseCsv(text);
      expect(rows).toHaveLength(1 + 3 + 1);
      expect(rows.slice(1, 4).map((r) => r[3])).toEqual(['project.created', 'team.updated', 'team.created']);
      expect(rows[4]![0]).toMatch(/^Export truncated: only the newest 3 of 5 entries/);
      expect(rows[4]).toHaveLength(1);
    } finally {
      exportLimits.maxRows = AUDIT_EXPORT_MAX_ROWS;
    }
  });

  it('exports in several batches without dropping or repeating a row', async () => {
    const s = await setup();
    await prisma.activityLog.deleteMany({ where: { organizationId: s.org.id } });
    const same = new Date('2027-05-01T00:00:00Z'); // many rows share a time, so paging must use the id too
    await prisma.activityLog.createMany({
      data: Array.from({ length: 2300 }, () => ({
        organizationId: s.org.id,
        action: 'issue.created',
        resourceType: 'issue',
        createdAt: same,
      })),
    });
    const rows = parseCsv((await csvOf(s)).text).slice(1);
    expect(rows).toHaveLength(2300);
    expect(new Set(rows.map((r) => r[0])).size).toBe(1);
  }, 60_000);
});

describe('retention setting', () => {
  it('defaults to forever and shows the minimum', async () => {
    const s = await setup();
    const res = await s.owner.get(`${base(s)}/activity/retention`).expect(200);
    expect(res.body.data.retention).toEqual({ days: null, minDays: 365 });
  });

  it('accepts forever or 365 days and more, and refuses anything else', async () => {
    const s = await setup();
    const put = (body: object) => s.owner.put(`${base(s)}/activity/retention`, body);
    expect((await put({ days: 365 })).body.data.retention.days).toBe(365);
    expect((await put({ days: 1000 })).body.data.retention.days).toBe(1000);
    expect((await put({ days: null })).body.data.retention.days).toBeNull();
    for (const bad of [{ days: 364 }, { days: 0 }, { days: -5 }, { days: 12.5 }, { days: '400' }, {}]) {
      expect((await put(bad)).status).toBe(422);
    }
  });

  it('logs every change with the old and the new value, and nothing when nothing changed', async () => {
    const s = await setup();
    const put = (days: number | null) => s.admin.client.put(`${base(s)}/activity/retention`, { days }).expect(200);
    await put(730);
    await put(730);
    await put(null);
    const entries = await prisma.activityLog.findMany({
      where: { organizationId: s.org.id, action: 'audit.retention_changed' },
      orderBy: { createdAt: 'asc' },
    });
    expect(entries.map((e) => e.metadata)).toEqual([
      { from: null, to: 730 },
      { from: 730, to: null },
    ]);
    expect(entries[0]!.actorId).toBe(
      (await prisma.user.findUniqueOrThrow({ where: { email: 'admin@example.com' } })).id,
    );
  });
});

describe('retention job', () => {
  async function entry(orgId: string, age: number, action = 'issue.created') {
    return prisma.activityLog.create({
      data: { organizationId: orgId, action, resourceType: 'issue', createdAt: daysAgo(age) },
    });
  }

  it('deletes only entries older than the setting, in batches, and never newer ones', async () => {
    const s = await setup();
    await prisma.activityLog.deleteMany({ where: { organizationId: s.org.id } });
    await prisma.organization.update({ where: { id: s.org.id }, data: { auditRetentionDays: 365 } });
    const old = [await entry(s.org.id, 366), await entry(s.org.id, 400), await entry(s.org.id, 900), await entry(s.org.id, 1200), await entry(s.org.id, 700)];
    const keep = [await entry(s.org.id, 364), await entry(s.org.id, 100), await entry(s.org.id, 1), await entry(s.org.id, 0)];

    const result = await purgeExpiredAuditEntries(new Date(), 2);
    expect(result.deleted).toBe(5);

    const left = await prisma.activityLog.findMany({ where: { organizationId: s.org.id } });
    const leftIds = left.map((r) => r.id);
    for (const e of old) expect(leftIds).not.toContain(e.id);
    for (const e of keep) expect(leftIds).toContain(e.id);

    const purged = left.filter((r) => r.action === 'audit.purged');
    expect(purged).toHaveLength(1);
    expect(purged[0]!.actorId).toBeNull();
    expect(purged[0]!.metadata).toMatchObject({ deleted: 5, retentionDays: 365 });
  });

  it('leaves workspaces set to forever, and other workspaces’ own settings, alone', async () => {
    const s = await setup();
    await prisma.activityLog.deleteMany({ where: { organizationId: s.org.id } });
    const other = await createOrg(await signedInClient('other@example.com', 'Olga Other'), 'Other Co');
    await prisma.activityLog.deleteMany({ where: { organizationId: other.id } });
    await prisma.organization.update({ where: { id: other.id }, data: { auditRetentionDays: 730 } });

    await entry(s.org.id, 5000); // forever (null)
    const mid = await entry(other.id, 500); // inside 730
    const stale = await entry(other.id, 800); // outside 730

    await purgeExpiredAuditEntries();
    expect(await prisma.activityLog.count({ where: { organizationId: s.org.id } })).toBe(1);
    const left = (await prisma.activityLog.findMany({ where: { organizationId: other.id } })).map((r) => r.id);
    expect(left).toContain(mid.id);
    expect(left).not.toContain(stale.id);
  });

  it('does nothing, and writes nothing, when there is nothing to delete', async () => {
    const s = await setup();
    await prisma.organization.update({ where: { id: s.org.id }, data: { auditRetentionDays: 365 } });
    const before = await prisma.activityLog.count({ where: { organizationId: s.org.id } });
    expect(await purgeExpiredAuditEntries()).toMatchObject({ deleted: 0 });
    expect(await prisma.activityLog.count({ where: { organizationId: s.org.id } })).toBe(before);
  });

  it('never removes the entry that records a retention change', async () => {
    const s = await setup();
    await s.owner.put(`${base(s)}/activity/retention`, { days: 365 }).expect(200);
    await purgeExpiredAuditEntries(new Date(Date.now() + 30 * DAY));
    expect(
      await prisma.activityLog.count({ where: { organizationId: s.org.id, action: 'audit.retention_changed' } }),
    ).toBe(1);
  });
});
