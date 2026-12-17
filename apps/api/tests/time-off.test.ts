import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { activityActions, addMember, createOrg, resetDatabase, resetKeepingUsers, signedInClient } from './helpers';

// The accounts of this file are made once and reused; every test still gets fresh workspaces.
beforeAll(resetDatabase);
beforeEach(resetKeepingUsers);

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio', { timezone: 'Asia/Kolkata' });
  const admin = await addMember(owner, org.id, 'admin@example.com', 'admin', 'Adam Admin');
  const manager = await addMember(owner, org.id, 'manager@example.com', 'manager', 'Mia Manager');
  const lead = await addMember(owner, org.id, 'lead@example.com', 'team_lead', 'Lena Lead');
  const otherLead = await addMember(owner, org.id, 'lead2@example.com', 'team_lead', 'Lou Lead');
  const ann = await addMember(owner, org.id, 'ann@example.com', 'employee', 'Ann Employee');
  const bob = await addMember(owner, org.id, 'bob@example.com', 'employee', 'Bob Employee');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');

  // Lena leads Alpha and Ann is in it. Bob reports to Mia and is in nobody's team.
  const team = (
    await owner
      .post(`/organizations/${org.id}/teams`, { name: 'Alpha', leadMemberIds: [lead.membershipId] })
      .expect(201)
  ).body.data.team;
  await owner
    .post(`/organizations/${org.id}/teams/${team.id}/members`, { memberId: ann.membershipId })
    .expect(201);
  await owner
    .patch(`/organizations/${org.id}/people/${bob.membershipId}`, {
      reportingManagerId: manager.membershipId,
    })
    .expect(200);
  return { owner, org, admin, manager, lead, otherLead, ann, bob, viewer, team };
}
type S = Awaited<ReturnType<typeof setup>>;

const path = (orgId: string, rest = '') => `/organizations/${orgId}/time-off${rest}`;
const week = { startDate: '2027-03-01', endDate: '2027-03-05', type: 'vacation' };

async function ask(s: S, who: { client: typeof s.owner }, body: object = week) {
  const res = await who.client.post(path(s.org.id), body).expect(201);
  return res.body.data.entry as {
    id: string;
    status: string;
    canDecide: boolean;
    canCancel: boolean;
  };
}

describe('requesting time off', () => {
  it('creates a pending entry for the caller, and logs it', async () => {
    const s = await setup();
    const entry = await ask(s, s.ann, { ...week, reason: 'Family trip' });
    expect(entry).toMatchObject({ status: 'pending', canDecide: false, canCancel: true });
    const mine = (await s.ann.client.get(path(s.org.id)).expect(200)).body.data.entries;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      startDate: '2027-03-01',
      endDate: '2027-03-05',
      reason: 'Family trip',
      member: { name: 'Ann Employee' },
    });
    expect(await activityActions(s.org.id)).toContain('time_off.requested');
  });

  it('validates dates, half days and overlap', async () => {
    const s = await setup();
    const post = (body: object) => s.ann.client.post(path(s.org.id), body);
    await post({ startDate: '2027-03-05', endDate: '2027-03-01' }).expect(422);
    await post({ startDate: '2027-03-01', endDate: '2027-03-02', halfDay: true }).expect(422);
    await post({ startDate: '2027-02-30', endDate: '2027-03-01' }).expect(422);
    await post({ startDate: '2027-01-01', endDate: '2028-03-01' }).expect(422);
    await post({ startDate: '2027-03-08', endDate: '2027-03-08', halfDay: true }).expect(201);

    await ask(s, s.ann);
    const clash = await post({ startDate: '2027-03-05', endDate: '2027-03-09' }).expect(409);
    expect(clash.body.errors.startDate).toBeDefined();
    // A different person may take the same days.
    await ask(s, s.bob);
  });

  it('keeps viewers out, and lets a rejected request be asked again', async () => {
    const s = await setup();
    await s.viewer.client.post(path(s.org.id), week).expect(403);
    const entry = await ask(s, s.bob);
    await s.manager.client
      .post(path(s.org.id, `/${entry.id}/decision`), { decision: 'rejected' })
      .expect(200);
    await ask(s, s.bob);
  });
});

describe('who may approve', () => {
  const decide = (s: S, who: { client: typeof s.owner }, id: string, decision = 'approved') =>
    who.client.post(path(s.org.id, `/${id}/decision`), { decision, note: 'ok' });

  it("lets the reporting manager decide, whatever the manager's role", async () => {
    const s = await setup();
    const entry = await ask(s, s.bob);
    const seen = (await s.manager.client.get(path(s.org.id, '?scope=review')).expect(200)).body.data
      .entries;
    expect(seen.map((e: { id: string }) => e.id)).toEqual([entry.id]);
    expect(seen[0].canDecide).toBe(true);

    const res = (await decide(s, s.manager, entry.id).expect(200)).body.data.entry;
    expect(res).toMatchObject({
      status: 'approved',
      decisionNote: 'ok',
      approver: { name: 'Mia Manager' },
    });
    expect(await activityActions(s.org.id)).toContain('time_off.approved');
    // The person sees the decision and its note.
    const mine = (await s.bob.client.get(path(s.org.id)).expect(200)).body.data.entries;
    expect(mine[0]).toMatchObject({ status: 'approved', decisionNote: 'ok' });
  });

  it('refuses an approver from another organization, whatever their role there', async () => {
    const s = await setup();
    const entry = await ask(s, s.ann);
    // Grace owns Other Co and is only an employee in Acme. Zed belongs to Acme not at all.
    const grace = await signedInClient('grace@example.com', 'Grace Hopper');
    const graceOrg = await createOrg(grace, 'Other Co');
    await addMember(s.owner, s.org.id, 'grace@example.com', 'employee', 'Grace Hopper', grace);
    const zed = await signedInClient('zed@example.com', 'Zed Stranger');
    const zedOrg = await createOrg(zed, 'Zed Co');

    const attempts = [
      [grace, s.org.id], // her Acme path: not her report, not her team
      [grace, graceOrg.id], // her own workspace: the entry is not there
      [zed, s.org.id], // no membership in Acme
      [zed, zedOrg.id],
    ] as const;
    for (const [who, orgId] of attempts) {
      await who.post(path(orgId, `/${entry.id}/decision`), { decision: 'approved' }).expect(404);
      await who.delete(path(orgId, `/${entry.id}`)).expect(404);
    }
    const row = await prisma.timeOffEntry.findUniqueOrThrow({ where: { id: entry.id } });
    expect(row).toMatchObject({ status: 'pending', approverId: null, decidedAt: null });
    expect(await activityActions(s.org.id)).not.toContain('time_off.approved');
  });

  it('lets a team lead decide for their own team only', async () => {
    const s = await setup();
    const annEntry = await ask(s, s.ann);
    const bobEntry = await ask(s, s.bob);
    // Lou leads nobody; Lena leads Alpha, where Ann is and Bob is not.
    await decide(s, s.otherLead, annEntry.id).expect(404);
    await decide(s, s.lead, bobEntry.id).expect(404);
    await decide(s, s.lead, annEntry.id).expect(200);
  });

  it('lets owner and admin decide anyone, including themselves', async () => {
    const s = await setup();
    await decide(s, s.admin, (await ask(s, s.ann)).id).expect(200);
    await decide(s, { client: s.owner }, (await ask(s, s.bob)).id, 'rejected').expect(200);
    await decide(s, s.admin, (await ask(s, s.admin)).id).expect(200);
    await decide(s, { client: s.owner }, (await ask(s, { client: s.owner })).id).expect(200);
  });

  it('refuses everyone else, including deciding your own request', async () => {
    const s = await setup();
    const entry = await ask(s, s.ann);
    // Viewers are refused outright. Another employee cannot even see the request.
    await decide(s, s.viewer, entry.id).expect(403);
    await decide(s, s.bob, entry.id).expect(404);
    // A manager who is not Ann's reporting manager cannot see or decide it.
    await decide(s, s.manager, entry.id).expect(404);
    // A team lead cannot approve their own leave, nor can a reporting manager their own.
    const leadOwn = await ask(s, s.lead);
    await decide(s, s.lead, leadOwn.id).expect(403);
    const managerOwn = await ask(s, s.manager);
    await decide(s, s.manager, managerOwn.id).expect(403);
    expect(await prisma.timeOffEntry.count({ where: { status: 'approved' } })).toBe(0);
  });

  it('decides a request once', async () => {
    const s = await setup();
    const entry = await ask(s, s.bob);
    await decide(s, s.manager, entry.id).expect(200);
    await decide(s, s.manager, entry.id, 'rejected').expect(409);
  });
});

describe('who sees whose time off', () => {
  it('shows each person their own, and approvers their people', async () => {
    const s = await setup();
    const ann = await ask(s, s.ann);
    const bob = await ask(s, s.bob);
    const ids = async (who: { client: typeof s.owner }, scope: string) =>
      (
        (await who.client.get(path(s.org.id, `?scope=${scope}`)).expect(200)).body.data.entries as {
          id: string;
        }[]
      )
        .map((e) => e.id)
        .sort();

    expect(await ids(s.ann, 'all')).toEqual([ann.id]);
    expect(await ids(s.bob, 'all')).toEqual([bob.id]);
    expect(await ids(s.lead, 'all')).toEqual([ann.id]);
    expect(await ids(s.manager, 'all')).toEqual([bob.id]);
    expect(await ids(s.otherLead, 'all')).toEqual([]);
    expect(await ids(s.admin, 'all')).toEqual([ann.id, bob.id].sort());
    expect(await ids({ client: s.owner }, 'all')).toEqual([ann.id, bob.id].sort());
    // Asking for someone else's person id does not widen what you see.
    const filtered = await s.ann.client
      .get(path(s.org.id, `?scope=all&memberId=${s.bob.membershipId}`))
      .expect(200);
    expect(filtered.body.data.entries).toEqual([]);
  });

  it('lets a person withdraw their own entry and an approver revoke one, nobody else', async () => {
    const s = await setup();
    const entry = await ask(s, s.ann);
    await s.bob.client.delete(path(s.org.id, `/${entry.id}`)).expect(404);
    await s.otherLead.client.delete(path(s.org.id, `/${entry.id}`)).expect(404);
    await s.ann.client.delete(path(s.org.id, `/${entry.id}`)).expect(200);

    const again = await ask(s, s.ann);
    await s.lead.client.delete(path(s.org.id, `/${again.id}`)).expect(200);
    expect(await prisma.timeOffEntry.count()).toBe(0);
    expect(await activityActions(s.org.id)).toContain('time_off.cancelled');
  });
});

describe('tenant isolation', () => {
  it("never shows or changes another organization's time off", async () => {
    const s = await setup();
    const entry = await ask(s, s.ann);
    const other = await signedInClient('other@example.com', 'Otto Other');
    const otherOrg = await createOrg(other, 'Other Co');

    await other.get(path(s.org.id)).expect(404);
    await other.post(path(s.org.id), week).expect(404);
    const mine = (await other.get(path(otherOrg.id, '?scope=all')).expect(200)).body.data;
    expect(mine.entries).toEqual([]);
    await other
      .post(path(otherOrg.id, `/${entry.id}/decision`), { decision: 'approved' })
      .expect(404);
    await other.delete(path(otherOrg.id, `/${entry.id}`)).expect(404);
    const row = await prisma.timeOffEntry.findUniqueOrThrow({ where: { id: entry.id } });
    expect(row.status).toBe('pending');
  });
});
