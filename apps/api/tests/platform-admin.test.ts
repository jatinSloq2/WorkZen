import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PLATFORM_ERROR_CHARS,
  PLATFORM_STAFF_IDLE_MINUTES,
  addDays,
  type PlatformOrgDetailDto,
  type PlatformOrgRowDto,
} from '@work/shared';
import { createApp } from '../src/app';
import { handleOutboxEvent } from '../src/jobs/outbox';
import { runDueRecurringRules } from '../src/jobs/recurring';
import { runDataExport } from '../src/jobs/data-exports';
import { sweepImports } from '../src/jobs/csv-import-run';
import { prisma } from '../src/lib/prisma';
import * as auditService from '../src/modules/audit/audit.service';
import { runImport } from '../src/modules/csv-import/csv-import.run';
import { fakeQueueStats, importRunJobs, mailbox, outboxJobs } from './fake-queues';
import { objects } from './fake-storage';
import { world, type World } from './accountability-helpers';
import {
  ORIGIN,
  PASSWORD,
  activityActions,
  client,
  rawPost,
  resetDatabase,
  resetKeepingUsers,
  signedInClient,
} from './helpers';
import { enableTwoFactor, nextCode, twoFactorUser } from './security-helpers';

/**
 * Platform admin: the staff area of the product owner. Staff accounts are made once (they keep
 * their accounts between tests); every test gets fresh workspaces and a fresh platform audit log.
 */

type Staff = { email: string; secret: string; userId: string };
let operator: Staff;
let viewer: Staff;

async function makeStaff(email: string, name: string, role: 'viewer' | 'operator'): Promise<Staff> {
  const { secret } = await twoFactorUser(email, name);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await prisma.platformStaff.create({ data: { userId: user.id, role } });
  return { email, secret, userId: user.id };
}

/** A staff member signed in the real way: password, then the two-factor code. */
async function staffClient(s: Staff, app?: ReturnType<typeof createApp>) {
  const c = client(app);
  const res = await c.post('/auth/login', { email: s.email, password: PASSWORD }).expect(200);
  await c.post('/auth/login/2fa', { challengeToken: res.body.data.challengeToken, code: nextCode(s.secret) }).expect(200);
  return c;
}

beforeAll(async () => {
  await resetDatabase();
  operator = await makeStaff('operator@platform.test', 'Opal Operator', 'operator');
  viewer = await makeStaff('viewer@platform.test', 'Vik Viewer', 'viewer');
});

beforeEach(async () => {
  await resetKeepingUsers();
  await prisma.platformAuditLog.deleteMany();
  fakeQueueStats.stats = [];
  fakeQueueStats.redisOk = true;
  objects.clear();
  importRunJobs.length = 0;
});

// No vi.restoreAllMocks() here: it would also undo the clock spy in security-helpers, and every
// later two-factor code would be refused as already used. A test restores its own spies.

const P = '/platform-admin';
const ENDPOINTS = ['/me', '/organizations', '/organizations/00000000-0000-4000-8000-000000000000', '/health', '/usage', '/audit'];

/** Counts the hand-built dataset: 8 members, 2 projects, 3 issues, 2 live attachments (3,345 bytes). */
async function dataset(w: World) {
  await w.owner.post(`${w.base}/projects`, { key: 'OPS', name: 'Operations' }).expect(201);
  const mk = async (title: string, description: string) =>
    (await w.owner.post(`${w.base}/issues`, { projectId: w.web.id, title, description }).expect(201)).body.data.issue as {
      id: string;
      key: string;
    };
  const a = await mk('Secret roadmap', 'Confidential description text');
  const b = await mk('Pricing leak', 'Another private description');
  await mk('Third issue', 'Nothing');
  const attach = (issueId: string, filename: string, size: number, deletedAt: Date | null = null) =>
    prisma.attachment.create({
      data: { organizationId: w.org.id, issueId, filename, contentType: 'application/pdf', size, storageKey: `k/${filename}`, deletedAt },
    });
  await attach(a.id, 'merger-plans.pdf', 1000);
  await attach(b.id, 'salary-table.pdf', 2345);
  await attach(b.id, 'deleted-file.pdf', 99_999, new Date());
  await prisma.comment.create({
    data: { organizationId: w.org.id, issueId: a.id, body: { type: 'doc', content: [] }, bodyText: 'Confidential comment body' },
  });
}
const SECRETS = [
  'Secret roadmap',
  'Pricing leak',
  'Third issue',
  'Confidential description text',
  'Another private description',
  'merger-plans.pdf',
  'salary-table.pdf',
  'Confidential comment body',
  'Ann Employee',
  'Bob Employee',
  'Mia Manager',
  'Vera Viewer',
  'WEB-1',
];

describe('who can reach the platform area', () => {
  it('answers 404 to strangers: no session, an ordinary member, an organization owner, even a made-up path', async () => {
    const w = await world();
    const anonymous = client();
    for (const path of [...ENDPOINTS, '/nothing-here']) {
      const res = await anonymous.get(`${P}${path}`);
      expect(res.status, path).toBe(404);
    }
    expect((await anonymous.post(`${P}/organizations/${w.org.id}/suspend`, { reason: 'x'.repeat(20) })).status).toBe(404);
    for (const who of [w.owner, w.admin.client, w.ann.client, w.viewer.client]) {
      for (const path of ENDPOINTS) expect((await who.get(`${P}${path}`)).status, path).toBe(404);
      expect((await who.post(`${P}/organizations/${w.org.id}/suspend`, { reason: 'x'.repeat(20) })).status).toBe(404);
      expect((await who.post(`${P}/organizations/${w.org.id}/reactivate`, { reason: 'x'.repeat(20) })).status).toBe(404);
    }
    // The answer is the one a made-up address gets, so nothing says the area exists.
    const real = await w.owner.get(`${P}/health`);
    const fake = await w.owner.get('/no-such-area/health');
    expect(real.status).toBe(fake.status);
    expect(real.body.code).toBe(fake.body.code);
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: w.org.id } })).suspendedAt).toBeNull();
  });

  it('answers 404 to a person with two-factor who is not staff', async () => {
    const { c } = await twoFactorUser('notstaff@platform.test', 'Nina NotStaff');
    expect((await c.get(`${P}/me`)).status).toBe(404);
  });

  it('refuses staff without two-factor with a clear 403', async () => {
    const c = await signedInClient('nofactor@platform.test', 'Nora NoFactor');
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'nofactor@platform.test' } });
    await prisma.platformStaff.create({ data: { userId: user.id, role: 'operator' } });
    for (const path of ENDPOINTS) {
      const res = await c.get(`${P}${path}`);
      expect(res.status, path).toBe(403);
      expect(res.body.code).toBe('PLATFORM_TWO_FACTOR_REQUIRED');
      expect(res.body.message).toMatch(/two-factor/i);
    }
  });

  it('refuses a session that was not signed in with two-factor, then accepts a real sign-in', async () => {
    const c = await signedInClient('late@platform.test', 'Lara Late');
    const { secret } = await enableTwoFactor(c); // the session above started before two-factor was on
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'late@platform.test' } });
    await prisma.platformStaff.create({ data: { userId: user.id, role: 'viewer' } });
    const old = await c.get(`${P}/me`);
    expect(old.status).toBe(403);
    expect(old.body.code).toBe('PLATFORM_TWO_FACTOR_SIGN_IN');
    const fresh = await staffClient({ email: 'late@platform.test', secret, userId: user.id });
    expect((await fresh.get(`${P}/me`)).status).toBe(200);
  });

  it('refuses a disabled staff member, even with a live session', async () => {
    const c = await staffClient(viewer);
    expect((await c.get(`${P}/me`)).status).toBe(200);
    await prisma.platformStaff.update({ where: { userId: viewer.userId }, data: { disabledAt: new Date() } });
    try {
      expect((await c.get(`${P}/me`)).status).toBe(404);
      expect((await c.get(`${P}/organizations`)).status).toBe(404);
    } finally {
      await prisma.platformStaff.update({ where: { userId: viewer.userId }, data: { disabledAt: null } });
    }
    expect((await c.get(`${P}/me`)).status).toBe(200);
  });

  it('says who the staff member is and what the role can do', async () => {
    const op = await (await staffClient(operator)).get(`${P}/me`).expect(200);
    expect(op.body.data).toEqual({ email: operator.email, name: 'Opal Operator', role: 'operator', canSuspend: true });
    const vw = await (await staffClient(viewer)).get(`${P}/me`).expect(200);
    expect(vw.body.data).toMatchObject({ role: 'viewer', canSuspend: false });
  });

  it('ends a staff session after two hours idle, and keeps one that is only a little idle', async () => {
    const c = await staffClient(operator);
    const session = await prisma.session.findFirstOrThrow({ where: { userId: operator.userId, revokedAt: null }, orderBy: { createdAt: 'desc' } });
    const idle = (minutes: number) =>
      prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date(Date.now() - minutes * 60_000) } });
    await idle(PLATFORM_STAFF_IDLE_MINUTES - 5);
    expect((await c.get(`${P}/me`)).status).toBe(200);
    await idle(PLATFORM_STAFF_IDLE_MINUTES + 1);
    const expired = await c.get(`${P}/me`);
    expect(expired.status).toBe(401);
    expect(expired.body.code).toBe('STAFF_SESSION_EXPIRED');
    expect((await prisma.session.findUniqueOrThrow({ where: { id: session.id } })).revokedAt).not.toBeNull();
    // The session is gone: the next request is not even recognized.
    expect((await c.get(`${P}/me`)).status).toBe(404);
  });

  it('limits every platform endpoint per staff member', async () => {
    const limited = createApp({ rateLimit: { enabled: true, store: 'memory' } });
    const a = await staffClient(operator, limited);
    const statuses = new Set<number>();
    let first429 = 0;
    for (let i = 1; i <= 125; i++) {
      const res = await a.get(`${P}/me`);
      statuses.add(res.status);
      if (res.status === 429 && !first429) first429 = i;
    }
    expect(first429).toBe(121);
    expect([...statuses].sort()).toEqual([200, 429]);
    // Another staff member has their own allowance.
    const b = await staffClient(viewer, limited);
    expect((await b.get(`${P}/me`)).status).toBe(200);
  });

  it('gives staff no access to a workspace through the normal API', async () => {
    const w = await world();
    const c = await staffClient(operator);
    expect((await c.get(`/organizations/${w.org.id}`)).status).toBe(404);
    expect((await c.get(`/organizations/${w.org.id}/projects`)).status).toBe(404);
    expect((await c.get(`/organizations/${w.org.id}/issues`)).status).toBe(404);
  });
});

describe('the organization list and detail', () => {
  it('counts members, projects and issues correctly and lists nothing else', async () => {
    const w = await world();
    await dataset(w);
    const c = await staffClient(viewer);
    const res = await c.get(`${P}/organizations`).expect(200);
    const rows = res.body.data.items as PlatformOrgRowDto[];
    expect(res.body.data.total).toBe(2);
    const a = rows.find((r) => r.id === w.org.id)!;
    const b = rows.find((r) => r.id === w.otherOrg.id)!;
    expect(a).toMatchObject({
      name: 'Acme Studio',
      slug: w.org.slug,
      owner: { name: 'Olive Owner', email: 'owner@example.com' },
      memberCount: 8,
      projectCount: 2,
      issueCount: 3,
      status: 'active',
    });
    expect(typeof a.lastActivityAt).toBe('string');
    expect(b).toMatchObject({ memberCount: 1, projectCount: 0, issueCount: 0, owner: { name: 'Otto Other', email: 'other@example.com' } });
    // Exactly the allowed keys.
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(
        ['createdAt', 'id', 'issueCount', 'lastActivityAt', 'memberCount', 'name', 'owner', 'projectCount', 'slug', 'status'].sort(),
      );
      expect(Object.keys(row.owner!).sort()).toEqual(['email', 'name']);
    }
    expect(Object.keys(res.body.data).sort()).toEqual(['items', 'page', 'pageSize', 'total']);
    const text = JSON.stringify(res.body);
    for (const secret of SECRETS) expect(text, secret).not.toContain(secret);
  });

  it('does not count a trashed issue', async () => {
    const w = await world();
    await dataset(w);
    await prisma.issue.updateMany({ where: { organizationId: w.org.id, title: 'Third issue' }, data: { deletedAt: new Date() } });
    const rows = (await (await staffClient(viewer)).get(`${P}/organizations`).expect(200)).body.data.items as PlatformOrgRowDto[];
    expect(rows.find((r) => r.id === w.org.id)!.issueCount).toBe(2);
  });

  it('searches by name, slug and owner email, never by what is inside a workspace', async () => {
    const w = await world();
    await dataset(w);
    const c = await staffClient(viewer);
    const ids = async (q: string, extra = '') =>
      ((await c.get(`${P}/organizations?q=${encodeURIComponent(q)}${extra}`).expect(200)).body.data.items as PlatformOrgRowDto[]).map((r) => r.id);
    expect(await ids('Acme')).toEqual([w.org.id]);
    expect(await ids('other co')).toEqual([w.otherOrg.id]);
    expect(await ids(w.org.slug)).toEqual([w.org.id]);
    expect(await ids('owner@example')).toEqual([w.org.id]);
    expect(await ids('other@example.com')).toEqual([w.otherOrg.id]);
    expect(await ids('nothing-matches-this')).toEqual([]);
    // Content, member names and keys are not searchable.
    for (const q of ['Secret roadmap', 'Pricing leak', 'merger-plans', 'Confidential', 'WEB-1', 'Ann Employee', 'ann@example.com', 'Website']) {
      expect(await ids(q), q).toEqual([]);
    }
  });

  it('filters by status and pages the list', async () => {
    const w = await world();
    await prisma.organization.update({ where: { id: w.otherOrg.id }, data: { suspendedAt: new Date(), suspendedReason: 'Unpaid invoice' } });
    const c = await staffClient(viewer);
    const status = async (s: string) =>
      ((await c.get(`${P}/organizations?status=${s}`).expect(200)).body.data.items as PlatformOrgRowDto[]).map((r) => [r.id, r.status]);
    expect(await status('suspended')).toEqual([[w.otherOrg.id, 'suspended']]);
    expect(await status('active')).toEqual([[w.org.id, 'active']]);
    const one = (await c.get(`${P}/organizations?pageSize=1&page=2`).expect(200)).body.data;
    expect(one).toMatchObject({ total: 2, page: 2, pageSize: 1 });
    expect(one.items).toHaveLength(1);
    expect((await c.get(`${P}/organizations?status=deleted`)).status).toBe(422);
    expect((await c.get(`${P}/organizations?sort=issues`)).status).toBe(422);
  });

  it('shows storage use, status and the last 20 staff entries on the detail, and still no content', async () => {
    const w = await world();
    await dataset(w);
    const c = await staffClient(viewer);
    const res = await c.get(`${P}/organizations/${w.org.id}`).expect(200);
    const detail = res.body.data.organization as PlatformOrgDetailDto;
    expect(detail.storageBytes).toBe(3345); // the deleted attachment is not counted
    expect(detail).toMatchObject({ memberCount: 8, projectCount: 2, issueCount: 3, suspendedAt: null, suspendedReason: null });
    expect(Object.keys(detail).sort()).toEqual(
      ['createdAt', 'id', 'issueCount', 'lastActivityAt', 'memberCount', 'name', 'owner', 'projectCount', 'recentAudit', 'slug', 'status', 'storageBytes', 'suspendedAt', 'suspendedReason'].sort(),
    );
    const text = JSON.stringify(res.body);
    for (const secret of SECRETS) expect(text, secret).not.toContain(secret);

    for (let i = 0; i < 25; i++) {
      await prisma.platformAuditLog.create({
        data: { staffUserId: viewer.userId, staffEmail: viewer.email, action: 'org.viewed', organizationId: w.org.id, createdAt: new Date(Date.now() - (i + 1) * 3_600_000 * 2) },
      });
    }
    const again = (await c.get(`${P}/organizations/${w.org.id}`).expect(200)).body.data.organization as PlatformOrgDetailDto;
    expect(again.recentAudit).toHaveLength(20);
    expect(Object.keys(again.recentAudit[0]!).sort()).toEqual(['action', 'createdAt', 'id', 'organizationId', 'organizationName', 'reason', 'staffEmail']);
  });

  it('answers 404 for an unknown or malformed organization id', async () => {
    const c = await staffClient(viewer);
    expect((await c.get(`${P}/organizations/not-an-id`)).status).toBe(404);
    expect((await c.get(`${P}/organizations/00000000-0000-4000-8000-000000000000`)).status).toBe(404);
  });
});

describe('suspend and reactivate', () => {
  const suspendPath = (id: string) => `${P}/organizations/${id}/suspend`;
  const reactivatePath = (id: string) => `${P}/organizations/${id}/reactivate`;
  const REASON = 'Unpaid invoice for three months';

  it('needs the operator role and a reason of 10 to 300 characters', async () => {
    const w = await world();
    const v = await staffClient(viewer);
    expect((await v.post(suspendPath(w.org.id), { reason: REASON })).status).toBe(403);
    expect((await v.post(reactivatePath(w.org.id), { reason: REASON })).status).toBe(403);
    const op = await staffClient(operator);
    for (const body of [{}, { reason: '' }, { reason: 'too short' }, { reason: 'x'.repeat(301) }, { reason: REASON, extra: true }]) {
      expect((await op.post(suspendPath(w.org.id), body)).status, JSON.stringify(body)).toBe(422);
    }
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: w.org.id } })).suspendedAt).toBeNull();
    expect(await prisma.platformAuditLog.count({ where: { action: 'org.suspended' } })).toBe(0);
    const ok = await op.post(suspendPath(w.org.id), { reason: '  ' + REASON + '  ' }).expect(200);
    expect(ok.body.data.organization).toMatchObject({ status: 'suspended', suspendedReason: REASON });
  });

  it('locks members out with ORG_SUSPENDED, leaves data alone, and restores everything on reactivation', async () => {
    const w = await world();
    await dataset(w);
    const before = await prisma.issue.count({ where: { organizationId: w.org.id } });
    const op = await staffClient(operator);
    await op.post(suspendPath(w.org.id), { reason: REASON }).expect(200);

    for (const who of [w.admin.client, w.manager.client, w.ann.client, w.viewer.client]) {
      for (const path of ['', '/projects', '/issues', '/members', '/overview']) {
        const res = await who.get(`${w.base}${path}`);
        expect(res.status, path).toBe(403);
        expect(res.body.code).toBe('ORG_SUSPENDED');
        expect(res.body.message).toMatch(/suspended/i);
      }
      expect((await who.post(`${w.base}/issues`, { projectId: w.web.id, title: 'Blocked' })).status).toBe(403);
    }
    expect(await prisma.issue.count({ where: { organizationId: w.org.id } })).toBe(before); // nothing deleted or created
    // A person outside the workspace still learns nothing: 404, not 403.
    expect((await w.other.get(w.base)).status).toBe(404);
    // Other workspaces are untouched.
    expect((await w.other.get(`/organizations/${w.otherOrg.id}/projects`)).status).toBe(200);
    // The owner reads the notice: the workspace record says why.
    const notice = await w.owner.get(w.base).expect(200);
    expect(notice.body.data.organization).toMatchObject({ suspendedReason: REASON });
    expect(notice.body.data.organization.suspendedAt).toEqual(expect.any(String));
    expect((await w.owner.get(`${w.base}/projects`)).status).toBe(403);
    expect((await w.owner.get(`${w.base}/issues`)).body.code).toBe('ORG_SUSPENDED');
    // Switching workspaces still lists it, marked as suspended.
    const mine = await w.owner.get('/organizations').expect(200);
    expect(mine.body.data.organizations.find((o: { id: string }) => o.id === w.org.id).suspendedAt).toEqual(expect.any(String));

    await op.post(reactivatePath(w.org.id), { reason: 'Invoice paid in full' }).expect(200);
    for (const path of ['', '/projects', '/issues']) expect((await w.ann.client.get(`${w.base}${path}`)).status, path).toBe(200);
    const row = await prisma.organization.findUniqueOrThrow({ where: { id: w.org.id } });
    expect([row.suspendedAt, row.suspendedReason, row.suspendedByStaffId]).toEqual([null, null, null]);
  });

  it('lets the owner, and only the owner, use the workspace data export while suspended', async () => {
    const w = await world();
    await dataset(w);
    await (await staffClient(operator)).post(suspendPath(w.org.id), { reason: REASON }).expect(200);

    // Not the admin, not anyone else.
    for (const who of [w.admin.client, w.manager.client, w.ann.client]) {
      expect((await who.post(`${w.base}/data-exports`)).body.code).toBe('ORG_SUSPENDED');
      expect((await who.get(`${w.base}/data-exports`)).status).toBe(403);
    }
    // The owner asks, the worker builds, the owner downloads.
    const requested = await w.owner.post(`${w.base}/data-exports`).expect(202);
    const id = requested.body.data.export.id as string;
    expect(await runDataExport(id)).toBe('done');
    expect((await w.owner.get(`${w.base}/data-exports`).expect(200)).body.data.exports).toHaveLength(1);
    expect((await w.owner.get(`${w.base}/data-exports/${id}`).expect(200)).body.data.export.status).toBe('done');
    const link = await w.owner.post(`${w.base}/data-exports/${id}/download`).expect(200);
    expect(link.body.data.url).toEqual(expect.any(String));
    // Everything else stays closed to the owner.
    expect((await w.owner.get(`${w.base}/members`)).status).toBe(403);
    expect((await w.owner.post(`${w.base}/projects`, { key: 'NEW', name: 'New' })).status).toBe(403);
  });

  it('refuses a second suspension and a reactivation of an active workspace', async () => {
    const w = await world();
    const op = await staffClient(operator);
    expect((await op.post(reactivatePath(w.org.id), { reason: REASON })).body.code).toBe('ORG_NOT_SUSPENDED');
    await op.post(suspendPath(w.org.id), { reason: REASON }).expect(200);
    const again = await op.post(suspendPath(w.org.id), { reason: 'A different reason entirely' });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('ORG_ALREADY_SUSPENDED');
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: w.org.id } })).suspendedReason).toBe(REASON);
    expect(await prisma.platformAuditLog.count({ where: { action: 'org.suspended' } })).toBe(1);
  });

  it('two staff suspending at once leave one suspension and one audit entry', async () => {
    const w = await world();
    const op = await staffClient(operator);
    const res = await Promise.all([
      op.post(suspendPath(w.org.id), { reason: REASON }),
      op.post(suspendPath(w.org.id), { reason: 'The second request, same time' }),
    ]);
    expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.platformAuditLog.count({ where: { action: 'org.suspended' } })).toBe(1);
    expect(await prisma.activityLog.count({ where: { organizationId: w.org.id, action: 'organization.suspended' } })).toBe(1);
  });

  it('writes both audit logs with the reason, and the owner can read theirs', async () => {
    const w = await world();
    const op = await staffClient(operator);
    await op.post(suspendPath(w.org.id), { reason: REASON }).expect(200);
    await op.post(reactivatePath(w.org.id), { reason: 'Invoice paid in full' }).expect(200);

    const platform = await prisma.platformAuditLog.findMany({
      where: { action: { in: ['org.suspended', 'org.reactivated'] } },
      orderBy: { createdAt: 'asc' },
    });
    expect(platform.map((p) => [p.action, p.reason, p.staffEmail, p.organizationId])).toEqual([
      ['org.suspended', REASON, operator.email, w.org.id],
      ['org.reactivated', 'Invoice paid in full', operator.email, w.org.id],
    ]);
    expect(platform[0]!.ip).toBeTruthy();

    const actions = await activityActions(w.org.id);
    expect(actions).toEqual(expect.arrayContaining(['organization.suspended', 'organization.reactivated']));
    const log = await prisma.activityLog.findMany({ where: { organizationId: w.org.id, action: { in: ['organization.suspended', 'organization.reactivated'] } }, orderBy: { createdAt: 'asc' } });
    expect(log.map((l) => (l.metadata as { reason: string }).reason)).toEqual([REASON, 'Invoice paid in full']);
    // The workspace's own entry does not name the staff member.
    expect(log.every((l) => l.actorId === null)).toBe(true);
    expect(JSON.stringify(log)).not.toContain(operator.email);
    // The owner sees it in their audit trail.
    const trail = await w.owner.get(`${w.base}/activity`).expect(200);
    expect(JSON.stringify(trail.body)).toContain('organization.reactivated');
  });

  it('writes nothing when one of the writes fails (one transaction)', async () => {
    const w = await world();
    const op = await staffClient(operator);
    const spy = vi.spyOn(auditService, 'record').mockRejectedValueOnce(new Error('disk full'));
    const res = await op.post(suspendPath(w.org.id), { reason: REASON });
    expect(res.status).toBe(500);
    expect(spy).toHaveBeenCalled();
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: w.org.id } })).suspendedAt).toBeNull();
    expect(await prisma.platformAuditLog.count({ where: { action: 'org.suspended' } })).toBe(0);
    expect(await prisma.activityLog.count({ where: { organizationId: w.org.id, action: 'organization.suspended' } })).toBe(0);
    expect(await prisma.outboxEvent.count({ where: { organizationId: w.org.id, type: { startsWith: 'platform.' } } })).toBe(0);
    // And the same request works afterwards.
    await op.post(suspendPath(w.org.id), { reason: REASON }).expect(200);
  });

  it('emails the owner through the outbox, for both changes, and nobody else', async () => {
    const w = await world();
    const op = await staffClient(operator);
    mailbox.length = 0;
    outboxJobs.length = 0;
    await op.post(suspendPath(w.org.id), { reason: REASON }).expect(200);
    const events = await prisma.outboxEvent.findMany({ where: { organizationId: w.org.id, type: { startsWith: 'platform.' } } });
    expect(events.map((e) => e.type)).toEqual(['platform.org_suspended']);
    expect(outboxJobs).toContain(events[0]!.id);
    expect(mailbox).toHaveLength(0); // nothing is sent until the worker handles the event
    await handleOutboxEvent(events[0]!.id);
    expect(mailbox.map((m) => m.to)).toEqual(['owner@example.com']);
    expect(mailbox[0]!.subject).toMatch(/suspended/i);
    expect(mailbox[0]!.text).toContain(REASON);
    // Handling it twice sends nothing more.
    await handleOutboxEvent(events[0]!.id);
    expect(mailbox).toHaveLength(1);

    await op.post(reactivatePath(w.org.id), { reason: 'Invoice paid in full' }).expect(200);
    const second = await prisma.outboxEvent.findFirstOrThrow({ where: { organizationId: w.org.id, type: 'platform.org_reactivated' } });
    await handleOutboxEvent(second.id);
    expect(mailbox).toHaveLength(2);
    expect(mailbox[1]!.subject).toMatch(/reactivated/i);
  });

  it('sends no ordinary notification email from a suspended workspace', async () => {
    const w = await world();
    const op = await staffClient(operator);
    await op.post(suspendPath(w.org.id), { reason: REASON }).expect(200);
    const event = await prisma.outboxEvent.create({
      data: { organizationId: w.org.id, type: 'issue.assigned', payload: { issueId: 'x', assigneeId: w.ann.membershipId } },
    });
    await handleOutboxEvent(event.id);
    expect((await prisma.outboxEvent.findUniqueOrThrow({ where: { id: event.id } })).processedAt).not.toBeNull();
    expect(await prisma.notification.count({ where: { organizationId: w.org.id } })).toBe(0);
  });
});

describe('background work of a suspended workspace', () => {
  const REASON = 'Abuse reports under review';
  const suspend = async (w: World) => (await staffClient(operator)).post(`${P}/organizations/${w.org.id}/suspend`, { reason: REASON }).expect(200);
  const reactivate = async (w: World) =>
    (await staffClient(operator)).post(`${P}/organizations/${w.org.id}/reactivate`, { reason: 'Resolved with the owner' }).expect(200);

  it('recurring tasks wait, then run after reactivation', async () => {
    const w = await world();
    const project = (await w.owner.post(`${w.base}/projects`, { key: 'OPS', name: 'Ops' }).expect(201)).body.data.project as { id: string };
    const template = (await w.owner.post(`${w.base}/issue-templates`, { name: 'Weekly', title: 'Report {{date}}' }).expect(201)).body.data.template as { id: string };
    const rule = (
      await w.owner
        .post(`${w.base}/recurring`, { projectId: project.id, templateId: template.id, name: 'Daily', kind: 'daily', timeOfDay: '09:00', startDate: '2027-01-01' })
        .expect(201)
    ).body.data.rule as { id: string };
    const due = new Date('2027-01-05T09:00:00Z');
    await prisma.recurringRule.update({ where: { id: rule.id }, data: { nextDueAt: due } });
    const now = new Date('2027-01-05T09:05:00Z');

    await suspend(w);
    const paused = await runDueRecurringRules(now);
    expect(paused.rules).toBe(0);
    expect(await prisma.issue.count({ where: { organizationId: w.org.id } })).toBe(0);
    const waiting = await prisma.recurringRule.findUniqueOrThrow({ where: { id: rule.id } });
    expect([waiting.paused, waiting.nextDueAt?.toISOString(), waiting.consecutiveFailures]).toEqual([false, due.toISOString(), 0]);

    await reactivate(w);
    const resumed = await runDueRecurringRules(now);
    expect(resumed.created).toBe(1);
    expect(await prisma.issue.count({ where: { organizationId: w.org.id } })).toBe(1);
  });

  const HEAD = 'Summary,Status,Priority,Assignee,Reporter,Labels,Description,Row id,Parent id';
  const MAPPING = { title: 0, status: 1, priority: 2, assignee: 3, reporter: 4, labels: [5], description: 6, rowId: 7, parentRowId: 8 };
  async function confirmedImport(w: World, rows: string[]) {
    const url = `${w.base}/projects/${w.web.id}/imports`;
    const csv = [HEAD, ...rows].join('\n');
    const up = await rawPost(w.owner, `${url}?filename=issues.csv`, Buffer.from(csv), 'text/csv').expect(201);
    const id = up.body.data.import.id as string;
    await w.owner.put(`${url}/${id}/mapping`, { mapping: MAPPING, options: { labelSeparator: 'pipe', createMissingLabels: true } }).expect(200);
    await w.owner.post(`${url}/${id}/preview`).expect(200);
    await w.owner.post(`${url}/${id}/confirm`).expect(202);
    return id;
  }
  const row = (title: string) => `${title},,,,,,,,`;

  it('an import that has not started waits, is not queued again by the sweep, and runs after reactivation', async () => {
    const w = await world();
    const id = await confirmedImport(w, [row('One'), row('Two')]);
    await prisma.importJob.update({ where: { id }, data: { confirmedAt: new Date(Date.now() - 10 * 60_000) } });
    await suspend(w);

    expect(await sweepImports(new Date())).toBe(0);
    importRunJobs.length = 0;
    const stats = await runImport(id);
    expect(stats.result).toBe('skipped');
    const waiting = await prisma.importJob.findUniqueOrThrow({ where: { id } });
    expect(waiting.status).toBe('queued'); // not failed, not canceled
    expect(waiting.failureReason).toBeNull();
    expect(await prisma.issue.count({ where: { organizationId: w.org.id } })).toBe(0);

    await reactivate(w);
    expect(await sweepImports(new Date())).toBe(1); // picked up again
    expect((await runImport(id)).result).toBe('done');
    expect(await prisma.issue.count({ where: { organizationId: w.org.id } })).toBe(2);
  });

  it('an import that is running stops at the next batch, goes back to the queue and finishes later', async () => {
    const w = await world();
    const id = await confirmedImport(w, [row('One'), row('Two'), row('Three')]);
    const stopped = await runImport(id, {
      batchSize: 1,
      afterRow: async (n) => {
        if (n === 1) await prisma.organization.update({ where: { id: w.org.id }, data: { suspendedAt: new Date(), suspendedReason: REASON } });
      },
    });
    expect(stopped.result).toBe('paused');
    const job = await prisma.importJob.findUniqueOrThrow({ where: { id } });
    expect([job.status, job.claimToken, job.failureReason]).toEqual(['queued', null, null]);
    expect(await prisma.issue.count({ where: { organizationId: w.org.id } })).toBe(1);

    await prisma.organization.update({ where: { id: w.org.id }, data: { suspendedAt: null, suspendedReason: null } });
    expect((await runImport(id, { batchSize: 1 })).result).toBe('done');
    // The row that already had an issue was not created again.
    expect(await prisma.issue.count({ where: { organizationId: w.org.id } })).toBe(3);
  });
});

describe('service health', () => {
  it('shows queue counts and failed jobs with truncated errors and no job data', async () => {
    fakeQueueStats.stats = [
      {
        name: 'email',
        counts: { waiting: 3, active: 1, delayed: 2, failed: 25 },
        failed: Array.from({ length: 25 }, (_, i) => ({
          name: 'send',
          finishedOn: Date.UTC(2027, 0, 1, 0, i),
          attemptsMade: 3,
          failedReason: `SMTP refused to deliver to customer@secret.example ${'x'.repeat(600)}`,
          // A real job object also carries its data. The page must never show it.
          data: { to: 'customer@secret.example', body: 'Confidential issue text' },
        })) as never,
        lastCompletedOn: Date.now() - 90_000,
      },
      { name: 'events', counts: { waiting: 0, active: 0, delayed: 0, failed: 0 }, failed: [], lastCompletedOn: null },
    ];
    const res = await (await staffClient(viewer)).get(`${P}/health`).expect(200);
    const h = res.body.data;
    const email = h.queues.find((q: { name: string }) => q.name === 'email');
    expect(email.counts).toEqual({ waiting: 3, active: 1, delayed: 2, failed: 25 });
    expect(email.failed).toHaveLength(20);
    expect(Object.keys(email.failed[0]).sort()).toEqual(['at', 'attempts', 'error', 'name']);
    expect(email.failed[0].error).toHaveLength(PLATFORM_ERROR_CHARS);
    expect(email.failed[0].error.endsWith('…')).toBe(true);
    expect(email.failed[0]).toMatchObject({ name: 'send', attempts: 3 });
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('Confidential issue text');
    // The response envelope is itself { data }, so look for a "data" key inside it.
    expect(JSON.stringify(h)).not.toContain('"data"');
    expect(h.worker.heartbeat).toBe('none');
    expect(h.worker.lastCompletedAgeSeconds).toBeGreaterThanOrEqual(89);
    expect(h.worker.lastCompletedAgeSeconds).toBeLessThan(120);
    expect(h.database).toEqual({ ok: true });
    expect(h.redis).toEqual({ ok: true });
    expect(Object.keys(h).sort()).toEqual(['checkedAt', 'database', 'emailDeliveries', 'outbox', 'queues', 'redis', 'worker']);
  });

  it('counts the outbox backlog and the email deliveries, and reports Redis down', async () => {
    const w = await world();
    await prisma.outboxEvent.create({ data: { organizationId: w.org.id, type: 'x.test', payload: {}, createdAt: new Date(Date.now() - 10 * 60_000) } });
    await prisma.outboxEvent.create({ data: { organizationId: w.org.id, type: 'x.test', payload: {} } });
    await prisma.outboxEvent.create({ data: { organizationId: w.org.id, type: 'x.test', payload: {}, processedAt: new Date() } });
    fakeQueueStats.redisOk = false;
    const h = (await (await staffClient(viewer)).get(`${P}/health`).expect(200)).body.data;
    expect(h.outbox.pending).toBeGreaterThanOrEqual(2);
    expect(h.outbox.pendingOlderThanFiveMinutes).toBeGreaterThanOrEqual(1);
    expect(h.redis).toEqual({ ok: false });
    expect(h.worker.lastCompletedAgeSeconds).toBeNull();
    expect(h.emailDeliveries).toEqual({ pending: expect.any(Number), failed: expect.any(Number) });
  });

  it('has no retry or delete endpoint', async () => {
    const c = await staffClient(operator);
    expect((await c.post(`${P}/health/retry`)).status).toBe(404);
    expect((await c.delete(`${P}/health/queues/email/jobs/1`)).status).toBe(404);
  });
});

describe('usage counts', () => {
  it('counts sign-ups per day and week, active organizations and totals from a known dataset', async () => {
    const w = await world();
    await dataset(w);
    const day = (n: number) => new Date(`${addDays(new Date().toISOString().slice(0, 10), n)}T12:00:00Z`);
    // Everyone signed up long ago, then three people on known days.
    await prisma.user.updateMany({ data: { createdAt: day(-200) } });
    const emails = ['ann@example.com', 'bob@example.com', 'dan@example.com'];
    const set = (email: string, d: Date) => prisma.user.update({ where: { email }, data: { createdAt: d } });
    await set(emails[0]!, day(-1));
    await set(emails[1]!, day(-1));
    await set(emails[2]!, day(-10));
    // Other Co: no session in the last week, and no audit entry in the last 30 days.
    await prisma.session.updateMany({ where: { user: { email: 'other@example.com' } }, data: { lastSeenAt: day(-20) } });
    await prisma.activityLog.updateMany({ where: { organizationId: w.otherOrg.id }, data: { createdAt: day(-40) } });

    const u = (await (await staffClient(viewer)).get(`${P}/usage`).expect(200)).body.data;
    expect(u.signupsPerDay).toHaveLength(90);
    const byDate = new Map<string, number>(u.signupsPerDay.map((d: { date: string; count: number }) => [d.date, d.count]));
    expect(byDate.get(day(-1).toISOString().slice(0, 10))).toBe(2);
    expect(byDate.get(day(-10).toISOString().slice(0, 10))).toBe(1);
    expect(u.signupsPerDay.reduce((n: number, d: { count: number }) => n + d.count, 0)).toBe(3);
    expect(u.signupsPerWeek.reduce((n: number, d: { count: number }) => n + d.count, 0)).toBe(3);
    for (const wk of u.signupsPerWeek) expect(new Date(`${wk.weekStart}T00:00:00Z`).getUTCDay()).toBe(1); // Mondays
    expect(u.activeOrganizations).toEqual({ last7Days: 1, last30Days: 2 });
    expect(u.totals).toMatchObject({ organizations: 2, projects: 2, issues: 3, storageBytes: 3345 });
    expect(u.totals.users).toBe(await prisma.user.count());
    expect(Object.keys(u).sort()).toEqual(['activeOrganizations', 'generatedAt', 'signupsPerDay', 'signupsPerWeek', 'totals']);
    // Only totals and counts: no organization, no person.
    expect(JSON.stringify(u)).not.toContain('Acme');
    expect(JSON.stringify(u)).not.toContain('@');
  });
});

describe('the audit trail', () => {
  it('lists staff actions with staff email, action, organization name, reason and time', async () => {
    const w = await world();
    const op = await staffClient(operator);
    await op.post(`${P}/organizations/${w.org.id}/suspend`, { reason: 'Abuse reports under review' }).expect(200);
    await op.get(`${P}/organizations/${w.org.id}`).expect(200);
    const res = await (await staffClient(viewer)).get(`${P}/audit`).expect(200);
    const items = res.body.data.items as { action: string; staffEmail: string; organizationName: string; reason: string | null; createdAt: string }[];
    expect(items.map((i) => i.action).sort()).toEqual(['org.suspended', 'org.viewed']);
    const suspended = items.find((i) => i.action === 'org.suspended')!;
    expect(suspended).toMatchObject({ staffEmail: operator.email, organizationName: 'Acme Studio', reason: 'Abuse reports under review' });
    for (const i of items) expect(Object.keys(i).sort()).toEqual(['action', 'createdAt', 'id', 'organizationId', 'organizationName', 'reason', 'staffEmail']);
    expect(res.body.data).toMatchObject({ total: 2, page: 1, pageSize: 25 });
    expect((await (await staffClient(viewer)).get(`${P}/audit?pageSize=1`).expect(200)).body.data.items).toHaveLength(1);
  });

  it('records org.viewed once per staff, organization and hour', async () => {
    const w = await world();
    const op = await staffClient(operator);
    const views = () => prisma.platformAuditLog.findMany({ where: { action: 'org.viewed', organizationId: w.org.id }, orderBy: { createdAt: 'asc' } });
    await op.get(`${P}/organizations/${w.org.id}`).expect(200);
    await op.get(`${P}/organizations/${w.org.id}`).expect(200);
    await op.get(`${P}/organizations/${w.org.id}`).expect(200);
    expect(await views()).toHaveLength(1);
    // Another staff member's view is their own entry.
    await (await staffClient(viewer)).get(`${P}/organizations/${w.org.id}`).expect(200);
    expect(await views()).toHaveLength(2);
    // An hour later the same staff member's next view is recorded again.
    await prisma.platformAuditLog.updateMany({ where: { staffUserId: operator.userId }, data: { createdAt: new Date(Date.now() - 61 * 60_000) } });
    await op.get(`${P}/organizations/${w.org.id}`).expect(200);
    expect(await views()).toHaveLength(3);
    // The list does not count as opening a workspace.
    await op.get(`${P}/organizations`).expect(200);
    expect(await views()).toHaveLength(3);
  });

  it('cannot be changed or deleted through any endpoint', async () => {
    const w = await world();
    const op = await staffClient(operator);
    await op.post(`${P}/organizations/${w.org.id}/suspend`, { reason: 'Abuse reports under review' }).expect(200);
    const entry = await prisma.platformAuditLog.findFirstOrThrow({ where: { action: 'org.suspended' } });
    const raw = (method: 'put' | 'patch' | 'delete' | 'post', path: string) =>
      op.agent[method](`/api/v1${path}`).set({ Origin: ORIGIN }).send({ reason: 'rewritten history' });
    for (const method of ['put', 'patch', 'delete', 'post'] as const) {
      for (const path of [`${P}/audit`, `${P}/audit/${entry.id}`]) {
        expect((await raw(method, path)).status, `${method} ${path}`).toBe(404);
      }
    }
    expect(await prisma.platformAuditLog.findUniqueOrThrow({ where: { id: entry.id } })).toMatchObject({ reason: 'Abuse reports under review' });
    expect(await prisma.platformAuditLog.count()).toBe(1);
  });

  it('keeps an entry when its workspace is deleted', async () => {
    const w = await world();
    await (await staffClient(operator)).get(`${P}/organizations/${w.otherOrg.id}`).expect(200);
    await prisma.organization.delete({ where: { id: w.otherOrg.id } });
    const res = await (await staffClient(viewer)).get(`${P}/audit`).expect(200);
    const item = res.body.data.items.find((i: { organizationId: string }) => i.organizationId === w.otherOrg.id);
    expect(item).toMatchObject({ action: 'org.viewed', organizationName: null });
  });
});

describe('another organization', () => {
  it('an organization owner cannot reach any platform endpoint or suspend anyone', async () => {
    const w = await world();
    for (const who of [w.owner, w.other]) {
      for (const path of ENDPOINTS) expect((await who.get(`${P}${path}`)).status, path).toBe(404);
      for (const id of [w.org.id, w.otherOrg.id]) {
        expect((await who.post(`${P}/organizations/${id}/suspend`, { reason: 'x'.repeat(20) })).status).toBe(404);
      }
    }
    expect(await prisma.organization.count({ where: { suspendedAt: { not: null } } })).toBe(0);
    expect(await prisma.platformAuditLog.count()).toBe(0);
  });
});
