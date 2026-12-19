import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { mailbox, outboxJobs } from './fake-queues';

export const ORIGIN = 'http://localhost:3000';
export const PASSWORD = 'correct horse battery';

export const app = createApp({ rateLimit: { enabled: false, store: 'memory' } });

export async function resetDatabase() {
  // An issue's type and status are protected (ON DELETE RESTRICT), so issues go first. After
  // that, deleting organizations cascades to members, projects, invitations and the activity log.
  await prisma.issue.deleteMany();
  await prisma.organization.deleteMany();
  await prisma.session.deleteMany();
  await prisma.emailVerification.deleteMany();
  await prisma.passwordReset.deleteMany();
  await prisma.user.deleteMany();
  mailbox.length = 0;
  outboxJobs.length = 0;
}

/**
 * Like resetDatabase, but keeps the accounts and their sessions. Suites that sign the same people
 * in once (beforeAll) call this between tests, so every test still gets fresh workspaces, and
 * everything that hangs off a workspace (members, issues, billing, notifications) goes with them.
 */
export async function resetKeepingUsers() {
  await prisma.issue.deleteMany();
  await prisma.organization.deleteMany();
  outboxJobs.length = 0;
}

/** A supertest agent that sends the Origin header a browser would. */
export function client(testApp = app) {
  const agent = request.agent(testApp);
  const origin = { Origin: ORIGIN };
  return {
    agent,
    get: (path: string) => agent.get(`/api/v1${path}`),
    post: (path: string, body?: object) =>
      agent
        .post(`/api/v1${path}`)
        .set(origin)
        .send(body ?? {}),
    put: (path: string, body?: object) =>
      agent
        .put(`/api/v1${path}`)
        .set(origin)
        .send(body ?? {}),
    patch: (path: string, body?: object) =>
      agent
        .patch(`/api/v1${path}`)
        .set(origin)
        .send(body ?? {}),
    delete: (path: string) => agent.delete(`/api/v1${path}`).set(origin),
  };
}

export function lastEmailTo(email: string) {
  return [...mailbox].reverse().find((m) => m.to === email);
}

export function tokenFrom(email: { text: string } | undefined) {
  const match = email?.text.match(/token=([^\s&]+)/);
  if (!match?.[1]) throw new Error('No token link found in email');
  return decodeURIComponent(match[1]);
}

export async function registerAndVerify(email = 'ada@example.com', name = 'Ada Lovelace') {
  const c = client();
  await c.post('/auth/register', { name, email, password: PASSWORD }).expect(201);
  await c.post('/auth/verify-email', { token: tokenFrom(lastEmailTo(email)) }).expect(200);
  return { email, name };
}

export async function signedInClient(email = 'ada@example.com', name = 'Ada Lovelace') {
  await registerAndVerify(email, name);
  const c = client();
  await c.post('/auth/login', { email, password: PASSWORD }).expect(200);
  return c;
}

type Client = ReturnType<typeof client>;

/** Posts raw bytes, as an upload does: the file is the body and its type is the Content-Type. */
export function rawPost(c: Client, path: string, body: Buffer, contentType: string) {
  return c.agent
    .post(`/api/v1${path}`)
    .set({ Origin: ORIGIN })
    .set('Content-Type', contentType)
    .send(body);
}

/** Creates a workspace and returns its summary. The caller becomes the owner. */
export async function createOrg(c: Client, name = 'Acme Studio', extra: object = {}) {
  const res = await c.post('/organizations', { name, ...extra }).expect(201);
  // Phase 15: new workspaces start on Free (3 members). Most suites add many members, so they run
  // on the unlimited Enterprise plan. billing.test.ts creates its workspaces without this helper.
  const enterprise = await prisma.plan.findUniqueOrThrow({ where: { code: 'enterprise' } });
  await prisma.organizationSubscription.updateMany({
    where: { organizationId: res.body.data.organization.id },
    data: { planId: enterprise.id },
  });
  return res.body.data.organization as {
    id: string;
    name: string;
    slug: string;
    timezone: string;
    role: string;
  };
}

/** Invites someone as `role`, signs them up if needed, and has them accept. Returns their client. */
export async function addMember(
  owner: Client,
  orgId: string,
  email: string,
  role: string,
  name = email.split('@')[0]!,
  /** Pass a client that is already signed in as `email` when the account exists. */
  existing?: Client,
) {
  await owner.post(`/organizations/${orgId}/invitations`, { email, role }).expect(201);
  const token = tokenFrom(lastEmailTo(email));
  const c = existing ?? (await signedInClient(email, name));
  await c.post('/invitations/accept', { token }).expect(200);
  const membership = await prisma.organizationMember.findFirstOrThrow({
    where: { organizationId: orgId, user: { email } },
  });
  return { client: c, membershipId: membership.id, userId: membership.userId };
}

export async function activityActions(orgId: string) {
  const rows = await prisma.activityLog.findMany({
    where: { organizationId: orgId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return rows.map((r) => r.action);
}

/**
 * Phase 6 tests move issues between any two statuses. Phase 7 narrows that, so those tests call
 * this first: every status may move to every other without a reason, and the projects skip review
 * and testing. The Phase 7 rules themselves are tested in workflow.test.ts against the real rows.
 * Safe to call again.
 */
export async function openRules(organizationId: string) {
  const statuses = await prisma.issueStatus.findMany({
    where: { organizationId },
    select: { id: true, workflowId: true },
  });
  await prisma.workflowTransition.deleteMany({ where: { organizationId } });
  await prisma.workflowTransition.createMany({
    data: statuses.flatMap((a) =>
      statuses
        .filter((b) => b.id !== a.id && b.workflowId === a.workflowId)
        .map((b) => ({
          organizationId,
          workflowId: a.workflowId,
          fromStatusId: a.id,
          toStatusId: b.id,
        })),
    ),
  });
  await prisma.project.updateMany({
    where: { organizationId },
    data: { reviewRequired: false, testingRequired: false },
  });
}
