import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { createOrg, resetDatabase, signedInClient } from './helpers';

beforeEach(resetDatabase);

/** Two workspaces, each with a project, so tests can try to cross the line. */
async function twoWorkspaces() {
  const a = await signedInClient('a@example.com', 'Alice A');
  const b = await signedInClient('b@example.com', 'Bob B');
  const orgA = await createOrg(a, 'Alpha Co');
  const orgB = await createOrg(b, 'Beta Co');
  const projectA = (
    await a.post(`/organizations/${orgA.id}/projects`, { key: 'ALP', name: 'Alpha' }).expect(201)
  ).body.data.project;
  const projectB = (
    await b.post(`/organizations/${orgB.id}/projects`, { key: 'BET', name: 'Beta' }).expect(201)
  ).body.data.project;
  const issueA = (
    await a
      .post(`/organizations/${orgA.id}/issues`, { projectId: projectA.id, title: 'Alpha issue' })
      .expect(201)
  ).body.data.issue;
  return { a, b, orgA, orgB, projectA, projectB, issueA };
}

describe('issues across workspaces', () => {
  it('answers 404 for another workspace’s issue, in every route', async () => {
    const t = await twoWorkspaces();
    const base = `/organizations/${t.orgB.id}/issues`;
    expect((await t.b.get(`${base}/${t.issueA.id}`)).status).toBe(404);
    expect((await t.b.get(`${base}/ALP-1`)).status).toBe(404);
    expect((await t.b.patch(`${base}/${t.issueA.id}`, { priority: 'low' })).status).toBe(404);
    expect((await t.b.delete(`${base}/${t.issueA.id}`)).status).toBe(404);
    // Another workspace's id in this workspace's URL is a stranger's workspace: 404 as well.
    expect((await t.b.get(`/organizations/${t.orgA.id}/issues`)).status).toBe(404);
  });

  it('refuses a project id from another workspace when creating', async () => {
    const t = await twoWorkspaces();
    const res = await t.b.post(`/organizations/${t.orgB.id}/issues`, {
      projectId: t.projectA.id,
      title: 'Cross-tenant',
    });
    expect(res.status).toBe(404);
  });

  it('refuses to link to another workspace’s issue', async () => {
    const t = await twoWorkspaces();
    const mine = (
      await t.b
        .post(`/organizations/${t.orgB.id}/issues`, {
          projectId: t.projectB.id,
          title: 'Beta issue',
        })
        .expect(201)
    ).body.data.issue;
    const res = await t.b.post(`/organizations/${t.orgB.id}/issues/${mine.id}/links`, {
      issue: t.issueA.id,
      type: 'relates',
    });
    expect(res.status).toBe(422);
  });
});

describe('issue tables enforce the tenant in the database itself', () => {
  it('refuses an issue whose project, type or status belongs to another workspace', async () => {
    const t = await twoWorkspaces();
    const typeB = await prisma.issueType.findFirstOrThrow({ where: { organizationId: t.orgB.id } });
    const statusB = await prisma.issueStatus.findFirstOrThrow({
      where: { organizationId: t.orgB.id },
    });
    const typeA = await prisma.issueType.findFirstOrThrow({ where: { organizationId: t.orgA.id } });
    const statusA = await prisma.issueStatus.findFirstOrThrow({
      where: { organizationId: t.orgA.id },
    });
    const valid = {
      organizationId: t.orgA.id,
      projectId: t.projectA.id,
      number: 900,
      typeId: typeA.id,
      statusId: statusA.id,
      title: 'Direct write',
    };
    await expect(
      prisma.issue.create({ data: { ...valid, projectId: t.projectB.id } }),
    ).rejects.toThrow();
    await expect(prisma.issue.create({ data: { ...valid, typeId: typeB.id } })).rejects.toThrow();
    await expect(
      prisma.issue.create({ data: { ...valid, statusId: statusB.id } }),
    ).rejects.toThrow();
    await expect(prisma.issue.create({ data: valid })).resolves.toBeTruthy();
  });

  it('refuses a label or a link that reaches into another workspace', async () => {
    const t = await twoWorkspaces();
    const labelB = await prisma.label.create({
      data: { organizationId: t.orgB.id, name: 'theirs' },
    });
    await expect(
      prisma.issueLabel.create({
        data: { organizationId: t.orgA.id, issueId: t.issueA.id, labelId: labelB.id },
      }),
    ).rejects.toThrow();

    const typeB = await prisma.issueType.findFirstOrThrow({ where: { organizationId: t.orgB.id } });
    const statusB = await prisma.issueStatus.findFirstOrThrow({
      where: { organizationId: t.orgB.id },
    });
    const issueB = await prisma.issue.create({
      data: {
        organizationId: t.orgB.id,
        projectId: t.projectB.id,
        number: 1,
        typeId: typeB.id,
        statusId: statusB.id,
        title: 'Beta',
      },
    });
    await expect(
      prisma.issueRelationship.create({
        data: {
          organizationId: t.orgA.id,
          sourceId: t.issueA.id,
          targetId: issueB.id,
          type: 'blocks',
        },
      }),
    ).rejects.toThrow();
  });

  it('refuses a duplicate issue number in a project', async () => {
    const t = await twoWorkspaces();
    const type = await prisma.issueType.findFirstOrThrow({ where: { organizationId: t.orgA.id } });
    const status = await prisma.issueStatus.findFirstOrThrow({
      where: { organizationId: t.orgA.id },
    });
    await expect(
      prisma.issue.create({
        data: {
          organizationId: t.orgA.id,
          projectId: t.projectA.id,
          number: t.issueA.number,
          typeId: type.id,
          statusId: status.id,
          title: 'Same number',
        },
      }),
    ).rejects.toThrow();
  });
});
