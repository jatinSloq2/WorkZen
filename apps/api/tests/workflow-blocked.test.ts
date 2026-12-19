import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { createOrg, resetDatabase, resetKeepingUsers, signedInClient } from './helpers';

// The blockers table arrives in Phase 9. Until then the hook answers false, so this file swaps
// it for one that says "blocked" and checks that the workflow honours it.
const blocked = vi.hoisted(() => ({ value: true }));
vi.mock('../src/modules/workflows/workflows.hooks', () => ({
  hasOpenBlocker: async () => blocked.value,
}));

// The accounts of this file are made once and reused; every test still gets fresh workspaces.
beforeAll(resetDatabase);
beforeEach(resetKeepingUsers);

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio');
  const project = (
    await owner
      .post(`/organizations/${org.id}/projects`, { key: 'WEB', name: 'Website' })
      .expect(201)
  ).body.data.project as { id: string };
  const issue = (
    await owner
      .post(`/organizations/${org.id}/issues`, { projectId: project.id, title: 'Held up' })
      .expect(201)
  ).body.data.issue as { id: string };
  const meta = (await owner.get(`/organizations/${org.id}/issues/meta`).expect(200)).body.data;
  const ids = Object.fromEntries(
    meta.statuses.map((x: { category: string; id: string }) => [x.category, x.id]),
  );
  return { owner, org, issue, ids };
}

describe('a blocked issue', () => {
  it('cannot move forward until the blocker is resolved', async () => {
    blocked.value = true;
    const { owner, org, issue, ids } = await setup();
    const url = `/organizations/${org.id}/issues/${issue.id}/transition`;
    const res = await owner.post(url, { statusId: ids.todo });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ISSUE_BLOCKED');
    expect(await prisma.issueStatusHistory.count({ where: { issueId: issue.id } })).toBe(1);

    blocked.value = false;
    await owner.post(url, { statusId: ids.todo }).expect(200);
  });

  it('may still move backward while blocked', async () => {
    blocked.value = false;
    const { owner, org, issue, ids } = await setup();
    const url = `/organizations/${org.id}/issues/${issue.id}/transition`;
    await owner.post(url, { statusId: ids.todo }).expect(200);
    blocked.value = true;
    await owner.post(url, { statusId: ids.backlog }).expect(200);
  });
});
