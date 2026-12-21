import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { relayOutboxEvent } from '../src/jobs/outbox';
import {
  createIssueWithin,
  type CreateIssueWithinParams,
} from '../src/modules/issues/issues.create';
import * as issuesRepo from '../src/modules/issues/issues.repository';
import { addMember, createOrg, resetDatabase, resetKeepingUsers, signedInClient } from './helpers';

// The accounts of this file are made once and reused; every test still gets fresh workspaces.
beforeAll(resetDatabase);
beforeEach(resetKeepingUsers);

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio');
  const employee = await addMember(owner, org.id, 'emp@example.com', 'employee', 'Eli Employee');
  const user = await prisma.user.findFirstOrThrow({ where: { email: 'owner@example.com' } });
  const member = await prisma.organizationMember.findFirstOrThrow({
    where: { organizationId: org.id, userId: user.id },
  });
  const res = await owner
    .post(`/organizations/${org.id}/projects`, { key: 'WEB', name: 'Project WEB' })
    .expect(201);
  const project = res.body.data.project as { id: string; key: string; name: string };
  const type = (await issuesRepo.listIssueTypes(org.id))[0]!;
  const status = (await issuesRepo.listDefaultStatuses(org.id))[0]!;
  const assignee = { id: employee.membershipId, user: { name: 'Eli Employee' } };
  return { owner, org, employee, user, member, project, type, status, assignee };
}
type S = Awaited<ReturnType<typeof setup>>;

const params = (s: S, over: Partial<CreateIssueWithinParams> = {}): CreateIssueWithinParams => ({
  organizationId: s.org.id,
  actor: { userId: s.user.id, memberId: s.member.id },
  project: s.project,
  typeId: s.type.id,
  statusId: s.status.id,
  parentId: null,
  title: 'Issue',
  description: null,
  priority: 'high',
  startDate: null,
  dueDate: null,
  estimateHours: null,
  assignee: null,
  reviewerId: null,
  labelIds: [],
  customValues: { defs: [], changes: [] },
  ...over,
});

const issueCount = (orgId: string) => prisma.issue.count({ where: { organizationId: orgId } });
const counter = async (projectId: string) =>
  (await prisma.project.findUniqueOrThrow({ where: { id: projectId } })).issueCounter;
const BOGUS = '00000000-0000-4000-8000-000000000000';

describe('createIssueWithin in one transaction', () => {
  it('creates a parent and its child atomically; both appear after the commit', async () => {
    const s = await setup();
    const made = await prisma.$transaction(async (tx) => {
      const parent = await createIssueWithin(tx, params(s, { title: 'Parent' }));
      // The child is written while the parent is still uncommitted.
      const child = await createIssueWithin(tx, params(s, { title: 'Child', parentId: parent.id }));
      expect(await tx.issue.count({ where: { organizationId: s.org.id } })).toBe(2);
      return { parent, child };
    });
    expect([made.parent.key, made.child.key]).toEqual(['WEB-1', 'WEB-2']);
    expect([made.parent.number, made.child.number]).toEqual([1, 2]);
    expect(await issueCount(s.org.id)).toBe(2);
    const child = await prisma.issue.findUniqueOrThrow({ where: { id: made.child.id } });
    expect(child.parentId).toBe(made.parent.id);
    expect(child.reporterId).toBe(s.member.id);
    expect(child.statusId).toBe(s.status.id);
    expect(await counter(s.project.id)).toBe(2);
  });

  it('rolls the first issue back when the second fails: nothing is left and no number is burned', async () => {
    const s = await setup();
    const outboxBefore = await prisma.outboxEvent.count({ where: { organizationId: s.org.id } });
    await expect(
      prisma.$transaction(async (tx) => {
        const first = await createIssueWithin(
          tx,
          params(s, { title: 'First', assignee: s.assignee }),
        );
        // A type that does not exist breaks the composite key, so the second write throws.
        await createIssueWithin(
          tx,
          params(s, { title: 'Second', parentId: first.id, typeId: BOGUS }),
        );
      }),
    ).rejects.toThrow();

    expect(await issueCount(s.org.id)).toBe(0);
    expect(await counter(s.project.id)).toBe(0);
    expect(await prisma.issueStatusHistory.count({ where: { organizationId: s.org.id } })).toBe(0);
    expect(
      await prisma.activityLog.count({
        where: { organizationId: s.org.id, action: { startsWith: 'issue.' } },
      }),
    ).toBe(0);
    expect(await prisma.outboxEvent.count({ where: { organizationId: s.org.id } })).toBe(
      outboxBefore,
    );

    // The next issue starts at number 1.
    const next = await prisma.$transaction((tx) => createIssueWithin(tx, params(s)));
    expect(next.key).toBe('WEB-1');
  });

  it('numbers gap-free and in call order, across commits and a rolled-back transaction', async () => {
    const s = await setup();
    const first = await prisma.$transaction(async (tx) => {
      const out = [];
      for (let i = 0; i < 4; i += 1) {
        out.push(await createIssueWithin(tx, params(s, { title: `I${i}` })));
      }
      return out;
    });
    expect(first.map((i) => i.number)).toEqual([1, 2, 3, 4]);

    await expect(
      prisma.$transaction(async (tx) => {
        await createIssueWithin(tx, params(s));
        throw new Error('later step failed');
      }),
    ).rejects.toThrow('later step');

    const second = await prisma.$transaction((tx) => createIssueWithin(tx, params(s)));
    expect(second.key).toBe('WEB-5');
    // POST /issues goes through the same path and continues the sequence.
    const viaApi = await s.owner
      .post(`/organizations/${s.org.id}/issues`, { projectId: s.project.id, title: 'Plain' })
      .expect(201);
    expect(viaApi.body.data.issue.key).toBe('WEB-6');

    const rows = await prisma.issue.findMany({
      where: { projectId: s.project.id },
      orderBy: { number: 'asc' },
    });
    const numbers = rows.map((i) => i.number);
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6]);
    expect(await counter(s.project.id)).toBe(6);
  });

  it('writes a history row, an audit entry and, with an assignee, an outbox event for each issue', async () => {
    const s = await setup();
    const outboxBefore = await prisma.outboxEvent.count({ where: { organizationId: s.org.id } });
    const out = await prisma.$transaction(async (tx) => [
      await createIssueWithin(tx, params(s, { title: 'A', assignee: s.assignee })),
      await createIssueWithin(tx, params(s, { title: 'B', assignee: s.assignee })),
      await createIssueWithin(tx, params(s, { title: 'C' })),
    ]);
    // Only an assignment writes an outbox row, as in POST /issues. The ids come back to the caller.
    expect(out.map((i) => i.outboxIds.length)).toEqual([1, 1, 0]);

    for (const issue of out) {
      const history = await prisma.issueStatusHistory.findMany({ where: { issueId: issue.id } });
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({
        fromStatusId: null,
        toStatusId: s.status.id,
        actorId: s.user.id,
      });
      const logs = await prisma.activityLog.findMany({
        where: { resourceId: issue.id },
        orderBy: { createdAt: 'asc' },
      });
      expect(logs[0]!.action).toBe('issue.created');
    }
    for (const issue of out.slice(0, 2)) {
      const events = await prisma.outboxEvent.findMany({
        where: { organizationId: s.org.id, payload: { path: '$.issueId', equals: issue.id } },
      });
      expect(events).toHaveLength(1);
      expect(events[0]!.id).toBe(issue.outboxIds[0]);
    }
    expect(await prisma.outboxEvent.count({ where: { organizationId: s.org.id } })).toBe(
      outboxBefore + 2,
    );
    // The caller relays after the commit; relaying must not fail.
    for (const id of out.flatMap((i) => i.outboxIds)) await relayOutboxEvent(id);
  });

  it('records the source of an issue in its audit entry', async () => {
    const s = await setup();
    const made = await prisma.$transaction((tx) =>
      createIssueWithin(tx, params(s, { source: { import: 'batch-1' } })),
    );
    const log = await prisma.activityLog.findFirstOrThrow({
      where: { resourceId: made.id, action: 'issue.created' },
    });
    expect(log.metadata).toMatchObject({ key: 'WEB-1', import: 'batch-1', parent: null });
  });
});

describe('a template tree and plain creates write the same rows', () => {
  it('matches key sequence, history, audit actions and outbox counts', async () => {
    const s = await setup();
    const leaf = (title: string) => ({ title });
    const tpl = (
      await s.owner
        .post(`/organizations/${s.org.id}/issue-templates`, {
          name: 'Tree',
          title: 'Root',
          priority: 'high',
          children: [leaf('One'), leaf('Two')],
        })
        .expect(201)
    ).body.data.template as { id: string };

    // Three plain creates: a root with an assignee and two children.
    const plain: { id: string; key: string }[] = [];
    const rootRes = await s.owner
      .post(`/organizations/${s.org.id}/issues`, {
        projectId: s.project.id,
        title: 'Root',
        priority: 'high',
        assigneeId: s.employee.membershipId,
      })
      .expect(201);
    plain.push(rootRes.body.data.issue as { id: string; key: string });
    for (const title of ['One', 'Two']) {
      const res = await s.owner
        .post(`/organizations/${s.org.id}/issues`, {
          projectId: s.project.id,
          title,
          parentId: plain[0]!.id,
        })
        .expect(201);
      plain.push(res.body.data.issue as { id: string; key: string });
    }

    const used = (
      await s.owner
        .post(`/organizations/${s.org.id}/issue-templates/${tpl.id}/issues`, {
          projectId: s.project.id,
          assigneeId: s.employee.membershipId,
        })
        .expect(201)
    ).body.data as { keys: string[]; issues: { id: string }[] };

    expect(plain.map((i) => i.key)).toEqual(['WEB-1', 'WEB-2', 'WEB-3']);
    expect(used.keys).toEqual(['WEB-4', 'WEB-5', 'WEB-6']);

    const shape = async (id: string) => {
      const row = await prisma.issue.findUniqueOrThrow({
        where: { id },
        include: { statusHistory: true, labels: true },
      });
      const logs = await prisma.activityLog.findMany({
        where: { resourceId: id },
        orderBy: { createdAt: 'asc' },
      });
      const events = await prisma.outboxEvent.count({
        where: { organizationId: s.org.id, payload: { path: '$.issueId', equals: id } },
      });
      return {
        statusId: row.statusId,
        reporterId: row.reporterId,
        assigneeId: row.assigneeId,
        priority: row.priority,
        hasParent: row.parentId !== null,
        history: row.statusHistory.map((h) => [h.fromStatusId, h.toStatusId, h.actorId]),
        actions: logs.map((l) => l.action),
        events,
      };
    };
    const a = await Promise.all(plain.map((i) => shape(i.id)));
    const b = await Promise.all(used.issues.map((i) => shape(i.id)));
    // Priority of the children differs by design (the template's own), so compare the rest.
    expect(b.map(({ priority: _p, ...rest }) => rest)).toEqual(
      a.map(({ priority: _p, ...rest }) => rest),
    );
    expect(b.map((x) => x.history.length)).toEqual([1, 1, 1]);
    expect(b.map((x) => x.events)).toEqual([1, 0, 0]);

    // The only difference in the audit entry: a template issue says which template made it.
    const fromTemplate = await prisma.activityLog.findFirstOrThrow({
      where: { resourceId: used.issues[0]!.id, action: 'issue.created' },
    });
    expect(fromTemplate.metadata).toMatchObject({ template: tpl.id, parent: null });
    const direct = await prisma.activityLog.findFirstOrThrow({
      where: { resourceId: plain[0]!.id, action: 'issue.created' },
    });
    expect(direct.metadata).not.toHaveProperty('template');
  });
});
