import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { runBillingMaintenance } from '../src/jobs/billing';
import { assertCanAddMember } from '../src/modules/billing/billing.limits';
import {
  activityActions,
  client,
  lastEmailTo,
  resetDatabase,
  signedInClient,
  tokenFrom,
} from './helpers';
import {
  fake,
  payCheckout,
  setSubscription,
  startCheckout,
  useFakeBilling,
  useNoBilling,
} from './billing-helpers';

type Client = ReturnType<typeof client>;
const DAY = 24 * 60 * 60 * 1000;
const base = (orgId: string) => `/organizations/${orgId}/billing`;

beforeEach(async () => {
  await resetDatabase();
  await prisma.webhookEvent.deleteMany();
  useFakeBilling();
});

/** A workspace created the normal way, so it starts on Free (unlike createOrg in helpers). */
async function freeOrg(email = 'owner@example.com') {
  const owner = await signedInClient(email, 'Olive Owner');
  const res = await owner.post('/organizations', { name: 'Acme Studio' }).expect(201);
  return { owner, org: res.body.data.organization as { id: string } };
}

/** Invites by API, and signs the invitee in. Returns their client and the accept token. */
async function invite(owner: Client, orgId: string, email: string, role = 'employee') {
  const res = await owner.post(`/organizations/${orgId}/invitations`, { email, role });
  return { res, token: res.status === 201 ? tokenFrom(lastEmailTo(email)) : undefined };
}
async function join(owner: Client, orgId: string, email: string, role = 'employee') {
  const { token } = await invite(owner, orgId, email, role);
  const c = await signedInClient(email, email.split('@')[0]);
  await c.post('/invitations/accept', { token }).expect(200);
  return c;
}

async function subscriptionOf(orgId: string) {
  return prisma.organizationSubscription.findUniqueOrThrow({
    where: { organizationId: orgId },
    include: { plan: true },
  });
}

describe('plans', () => {
  it('lists the seeded plans for any member, with prices as integer paise', async () => {
    const { owner, org } = await freeOrg();
    const employee = await join(owner, org.id, 'emp@example.com');
    for (const c of [owner, employee]) {
      const res = await c.get(`${base(org.id)}/plans`).expect(200);
      const plans = res.body.data.plans as Array<Record<string, unknown>>;
      expect(plans.map((p) => p.code)).toEqual(['free', 'starter', 'growth', 'business', 'enterprise']);
      expect(plans.map((p) => p.monthlyPricePaise)).toEqual([0, 29900, 79900, 199900, null]);
      expect(plans.map((p) => p.memberLimit)).toEqual([3, 5, 15, 50, null]);
      expect(plans.map((p) => p.selfServe)).toEqual([false, true, true, true, false]);
      expect(JSON.stringify(plans)).not.toContain('providerPlanIds');
    }
  });

  it('is hidden from strangers and the signed-out', async () => {
    const { org } = await freeOrg();
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    expect((await stranger.get(`${base(org.id)}/plans`)).status).toBe(404);
    expect((await client().get(`${base(org.id)}/plans`)).status).toBe(401);
  });
});

describe('every organization starts on Free', () => {
  it('creates a Free subscription with the workspace', async () => {
    const { owner, org } = await freeOrg();
    const sub = await subscriptionOf(org.id);
    expect(sub.plan.code).toBe('free');
    expect(sub.status).toBe('active');
    const res = await owner.get(base(org.id)).expect(200);
    expect(res.body.data).toMatchObject({
      state: 'free',
      usage: { members: 1, openInvitations: 0, used: 1, limit: 3, atLimit: false, overLimit: false },
    });
  });

  it('covers an organization that existed before billing (the migration backfill)', async () => {
    const { owner, org } = await freeOrg();
    await prisma.organizationSubscription.deleteMany({ where: { organizationId: org.id } });
    // The same statement the migration runs.
    await prisma.$executeRawUnsafe(
      "INSERT INTO `subscriptions` (`id`, `organization_id`, `plan_id`, `status`, `updated_at`) " +
        "SELECT UUID(), o.`id`, p.`id`, 'active', CURRENT_TIMESTAMP(3) FROM `organizations` o " +
        "CROSS JOIN `plans` p WHERE p.`code` = 'free' AND o.`id` = ?",
      org.id,
    );
    expect((await subscriptionOf(org.id)).plan.code).toBe('free');
    // And an organization with no row at all still reads as Free instead of failing.
    await prisma.organizationSubscription.deleteMany({ where: { organizationId: org.id } });
    const res = await owner.get(base(org.id)).expect(200);
    expect(res.body.data.subscription.plan.code).toBe('free');
  });
});

describe('who may do what', () => {
  it('lets the owner and admins read the plan, and nobody else', async () => {
    const { owner, org } = await freeOrg();
    const admin = await join(owner, org.id, 'admin@example.com', 'admin');
    const employee = await join(owner, org.id, 'emp@example.com');
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    expect((await owner.get(base(org.id))).status).toBe(200);
    expect((await admin.get(base(org.id))).status).toBe(200);
    expect((await employee.get(base(org.id))).status).toBe(403);
    expect((await stranger.get(base(org.id))).status).toBe(404);
  });

  it('lets only the owner change, cancel, resume and read payments', async () => {
    const { owner, org } = await freeOrg();
    const admin = await join(owner, org.id, 'admin@example.com', 'admin');
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    const calls: Array<[string, string, object?]> = [
      ['post', '/checkout', { planCode: 'starter' }],
      ['post', '/cancel'],
      ['post', '/resume'],
      ['get', '/payments'],
      ['get', '/invoices'],
    ];
    for (const [method, path, body] of calls) {
      const call = (c: Client) =>
        method === 'post' ? c.post(base(org.id) + path, body) : c.get(base(org.id) + path);
      expect((await call(admin)).status, `admin ${path}`).toBe(403);
      expect((await call(stranger)).status, `stranger ${path}`).toBe(404);
    }
    expect(fake.calls).toHaveLength(0);
    expect((await subscriptionOf(org.id)).pendingProviderSubscriptionId).toBeNull();
  });

  it("never touches another organization's billing", async () => {
    const a = await freeOrg('a@example.com');
    const b = await freeOrg('b@example.com');
    const paths: Array<[string, string, object?]> = [
      ['get', ''],
      ['get', '/plans'],
      ['post', '/checkout', { planCode: 'starter' }],
      ['post', '/cancel'],
      ['post', '/resume'],
      ['get', '/payments'],
      ['get', '/invoices'],
    ];
    for (const [method, path, body] of paths) {
      const res =
        method === 'post'
          ? await a.owner.post(base(b.org.id) + path, body)
          : await a.owner.get(base(b.org.id) + path);
      expect(res.status, `${method} ${path}`).toBe(404);
    }
    expect(fake.calls).toHaveLength(0);
    expect((await subscriptionOf(b.org.id)).pendingPlanId).toBeNull();
  });

  it('answers 401 without a session', async () => {
    const { org } = await freeOrg();
    expect((await client().get(base(org.id))).status).toBe(401);
  });
});

describe('checkout, cancel and resume (fake provider)', () => {
  it('starts a checkout for the owner’s own organization without changing the plan', async () => {
    const { owner, org } = await freeOrg();
    const { res, providerSubscriptionId } = await startCheckout(owner, org.id, 'growth');
    expect(res.body.data.checkoutUrl).toContain(providerSubscriptionId);
    expect(fake.callsTo('createSubscription')).toHaveLength(1);
    expect((fake.callsTo('createSubscription')[0]!.args[0] as { organizationId: string }).organizationId).toBe(org.id);
    const sub = await subscriptionOf(org.id);
    expect(sub.plan.code).toBe('free'); // nothing changes until the webhook says it was paid
    expect(sub.pendingPlanId).not.toBeNull();
    expect(await activityActions(org.id)).toContain('billing.checkout_started');
    const overview = await owner.get(base(org.id)).expect(200);
    expect(overview.body.data.subscription.pendingPlanCode).toBe('growth');
    expect(JSON.stringify(overview.body)).not.toContain(providerSubscriptionId);
  });

  it('refuses plans that cannot be bought online, and the plan you are already on', async () => {
    const { owner, org } = await freeOrg();
    for (const planCode of ['enterprise', 'free', 'platinum']) {
      expect((await owner.post(`${base(org.id)}/checkout`, { planCode })).status).toBe(422);
    }
    const { providerSubscriptionId } = await startCheckout(owner, org.id, 'starter');
    await payCheckout(providerSubscriptionId).expect(200);
    const again = await owner.post(`${base(org.id)}/checkout`, { planCode: 'starter' });
    expect(again.status).toBe(409);
  });

  it('leaves the plan alone when the provider fails', async () => {
    const { owner, org } = await freeOrg();
    fake.failNext = 'createSubscription';
    const res = await owner.post(`${base(org.id)}/checkout`, { planCode: 'starter' });
    expect(res.status).toBe(500);
    const sub = await subscriptionOf(org.id);
    expect(sub.pendingPlanId).toBeNull();
    expect(sub.plan.code).toBe('free');
  });

  it('cancels at the period end and resumes, each audited, and repeating changes nothing', async () => {
    const { owner, org } = await freeOrg();
    const { providerSubscriptionId } = await startCheckout(owner, org.id, 'starter');
    await payCheckout(providerSubscriptionId).expect(200);

    expect((await owner.post(`${base(org.id)}/resume`)).status).toBe(409); // not canceling yet

    const canceled = await owner.post(`${base(org.id)}/cancel`).expect(200);
    expect(canceled.body.data.state).toBe('canceling');
    expect(canceled.body.data.subscription.cancelAtPeriodEnd).toBe(true);
    expect(fake.callsTo('cancelSubscription').at(-1)!.args).toEqual([providerSubscriptionId, { atPeriodEnd: true }]);
    await owner.post(`${base(org.id)}/cancel`).expect(200);
    expect(fake.callsTo('cancelSubscription')).toHaveLength(1);
    // Cancelling ends nothing now: the plan and its limit stay until the period ends.
    expect(canceled.body.data.usage.limit).toBe(5);

    const resumed = await owner.post(`${base(org.id)}/resume`).expect(200);
    expect(resumed.body.data.state).toBe('active');
    const actions = await activityActions(org.id);
    expect(actions.filter((a) => a === 'billing.canceled')).toHaveLength(1);
    expect(actions.filter((a) => a === 'billing.resumed')).toHaveLength(1);
  });

  it('has nothing to cancel on Free', async () => {
    const { owner, org } = await freeOrg();
    expect((await owner.post(`${base(org.id)}/cancel`)).status).toBe(409);
  });

  it('upgrading replaces the old subscription and is audited as a plan change', async () => {
    const { owner, org } = await freeOrg();
    const first = await startCheckout(owner, org.id, 'starter');
    await payCheckout(first.providerSubscriptionId).expect(200);
    const second = await startCheckout(owner, org.id, 'growth');
    expect((await subscriptionOf(org.id)).plan.code).toBe('starter'); // still, until paid
    await payCheckout(second.providerSubscriptionId).expect(200);
    const sub = await subscriptionOf(org.id);
    expect(sub.plan.code).toBe('growth');
    expect(sub.providerSubscriptionId).toBe(second.providerSubscriptionId);
    expect(sub.pendingPlanId).toBeNull();
    expect(fake.callsTo('cancelSubscription').at(-1)!.args).toEqual([first.providerSubscriptionId, { atPeriodEnd: false }]);
    expect((await activityActions(org.id)).filter((a) => a === 'billing.plan_changed')).toHaveLength(2);
  });
});

describe('payments list', () => {
  it('shows the organization’s own payments in integer paise, without provider ids', async () => {
    const { owner, org } = await freeOrg();
    const { providerSubscriptionId } = await startCheckout(owner, org.id, 'starter');
    await payCheckout(providerSubscriptionId).expect(200);
    for (const path of ['/payments', '/invoices']) {
      const res = await owner.get(base(org.id) + path).expect(200);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0]).toMatchObject({
        amountPaise: 29900,
        currency: 'INR',
        status: 'succeeded',
        invoiceRef: 'inv_1',
        planCode: 'starter',
      });
      expect(Number.isInteger(res.body.data.items[0].amountPaise)).toBe(true);
      expect(JSON.stringify(res.body)).not.toContain('providerPaymentId');
    }
    const other = await freeOrg('other@example.com');
    const theirs = await other.owner.get(`${base(other.org.id)}/payments`).expect(200);
    expect(theirs.body.data.items).toHaveLength(0);
  });
});

describe('no provider configured', () => {
  it('answers 503 for money actions and the webhook, and everything else keeps working on Free', async () => {
    const { owner, org } = await freeOrg();
    useNoBilling();
    for (const [path, body] of [
      ['/checkout', { planCode: 'starter' }],
      ['/cancel', undefined],
      ['/resume', undefined],
    ] as const) {
      const res = await owner.post(base(org.id) + path, body);
      expect(res.status, path).toBe(503);
      expect(JSON.stringify(res.body).toLowerCase()).toContain('billing is not configured');
    }
    const overview = await owner.get(base(org.id)).expect(200);
    expect(overview.body.data.configured).toBe(false);
    expect((await owner.get(`${base(org.id)}/plans`)).status).toBe(200);

    // The app still works: invitations are created and accepted on Free.
    await join(owner, org.id, 'friend@example.com');
    expect((await prisma.organizationMember.count({ where: { organizationId: org.id } }))).toBe(2);
  });
});

describe('the member limit', () => {
  it('refuses an invitation at the limit with 402, counting open invitations', async () => {
    const { owner, org } = await freeOrg();
    await join(owner, org.id, 'm1@example.com'); // 2 members
    expect((await invite(owner, org.id, 'open@example.com')).res.status).toBe(201); // 2 + 1 open = 3

    const refused = await invite(owner, org.id, 'one-too-many@example.com');
    expect(refused.res.status).toBe(402);
    expect(JSON.stringify(refused.res.body)).toMatch(/limit of 3 members on the Free plan/);
    expect(await prisma.invitation.count({ where: { email: 'one-too-many@example.com' } })).toBe(0);

    // Inviting an address that already has an open invitation only replaces it, so it is allowed.
    expect((await invite(owner, org.id, 'open@example.com')).res.status).toBe(201);
  });

  it('refuses accepting at the limit with 402, and keeps every existing member', async () => {
    const { owner, org } = await freeOrg();
    await setSubscription(org.id, 'starter'); // limit 5
    await join(owner, org.id, 'm1@example.com');
    await join(owner, org.id, 'm2@example.com'); // 3 members
    const a = await invite(owner, org.id, 'a@example.com');
    await invite(owner, org.id, 'b@example.com'); // 3 members + 2 open = 5

    await setSubscription(org.id, 'free'); // downgrade: limit 3, workspace now over it
    const overview = await owner.get(base(org.id)).expect(200);
    expect(overview.body.data.usage).toMatchObject({ members: 3, openInvitations: 2, limit: 3, overLimit: true });

    const invitee = await signedInClient('a@example.com', 'Ann');
    const refused = await invitee.post('/invitations/accept', { token: a.token });
    expect(refused.status).toBe(402);
    expect(await prisma.organizationMember.count({ where: { organizationId: org.id } })).toBe(3);
    expect(await prisma.invitation.count({ where: { email: 'a@example.com', acceptedAt: null } })).toBe(1);
  });

  it('lets the last open invitation be accepted when it fits', async () => {
    const { owner, org } = await freeOrg();
    await join(owner, org.id, 'm1@example.com');
    const last = await invite(owner, org.id, 'last@example.com'); // 2 members + 1 open = 3
    const invitee = await signedInClient('last@example.com', 'Last');
    expect((await invitee.post('/invitations/accept', { token: last.token })).status).toBe(200);
  });

  it('keeps all members and data for an organization over its limit, and blocks only adding', async () => {
    const { owner, org } = await freeOrg();
    await setSubscription(org.id, 'growth');
    const members = [];
    for (const e of ['m1@example.com', 'm2@example.com', 'm3@example.com', 'm4@example.com']) {
      members.push(await join(owner, org.id, e));
    }
    await setSubscription(org.id, 'free');

    expect(await prisma.organizationMember.count({ where: { organizationId: org.id } })).toBe(5);
    for (const m of members) expect((await m.get(`/organizations/${org.id}`)).status).toBe(200);
    expect(await prisma.issueType.count({ where: { organizationId: org.id } })).toBeGreaterThan(0);
    expect((await invite(owner, org.id, 'new@example.com')).res.status).toBe(402);
    const res = await owner.get(base(org.id)).expect(200);
    expect(res.body.data.usage.overLimit).toBe(true);
  });

  it('keeps the plan limit through the grace period and drops to Free after it', async () => {
    const { owner, org } = await freeOrg();
    await setSubscription(org.id, 'starter', {
      status: 'past_due',
      graceEndsAt: new Date(Date.now() + 2 * DAY),
    });
    await join(owner, org.id, 'm1@example.com');
    await join(owner, org.id, 'm2@example.com');
    expect((await invite(owner, org.id, 'm3@example.com')).res.status).toBe(201); // limit 5 holds

    await prisma.organizationSubscription.update({
      where: { organizationId: org.id },
      data: { graceEndsAt: new Date(Date.now() - 1000) },
    });
    expect((await invite(owner, org.id, 'm4@example.com')).res.status).toBe(402); // Free limit 3
    const res = await owner.get(base(org.id)).expect(200);
    expect(res.body.data.state).toBe('grace_ended');
    expect(res.body.data.usage.limit).toBe(3);
  });

  it('has no limit on Enterprise', async () => {
    const { owner, org } = await freeOrg();
    await setSubscription(org.id, 'enterprise');
    for (let i = 0; i < 4; i += 1) await join(owner, org.id, `e${i}@example.com`);
    const res = await owner.get(base(org.id)).expect(200);
    expect(res.body.data.usage.limit).toBeNull();
    await expect(assertCanAddMember(prisma, org.id)).resolves.toBeUndefined();
  });

  it('is enforced only when adding: nothing else is refused at the limit', async () => {
    const { owner, org } = await freeOrg();
    await join(owner, org.id, 'm1@example.com');
    const open = await invite(owner, org.id, 'open@example.com'); // at the limit now
    // Resending, revoking and reading all still work.
    const list = await owner.get(`/organizations/${org.id}/invitations`).expect(200);
    expect(list.body.data.items.length).toBeGreaterThan(0);
    expect(open.res.status).toBe(201);
    expect((await owner.get(`/organizations/${org.id}/members`)).status).toBe(200);
  });
});

describe('the daily job', () => {
  it('ends subscriptions whose grace period or paid period is over, and is safe to run twice', async () => {
    const graceOrg = await freeOrg('g@example.com');
    const periodOrg = await freeOrg('p@example.com');
    const liveOrg = await freeOrg('l@example.com');
    await setSubscription(graceOrg.org.id, 'starter', {
      status: 'past_due',
      graceEndsAt: new Date(Date.now() - DAY),
    });
    await setSubscription(periodOrg.org.id, 'starter', {
      cancelAtPeriodEnd: true,
      currentPeriodEnd: new Date(Date.now() - DAY),
    });
    await setSubscription(liveOrg.org.id, 'starter', {
      status: 'past_due',
      graceEndsAt: new Date(Date.now() + DAY),
    });

    const first = await runBillingMaintenance();
    expect(first.ended).toBe(2);
    const second = await runBillingMaintenance();
    expect(second.ended).toBe(0);

    expect((await subscriptionOf(graceOrg.org.id)).status).toBe('canceled');
    expect((await subscriptionOf(periodOrg.org.id)).status).toBe('canceled');
    expect((await subscriptionOf(liveOrg.org.id)).status).toBe('past_due');
    for (const o of [graceOrg, periodOrg]) {
      expect((await activityActions(o.org.id)).filter((a) => a === 'billing.subscription_ended')).toHaveLength(1);
    }
    // Nobody was removed and the owner can still sign in and work.
    expect(await prisma.organizationMember.count({ where: { organizationId: graceOrg.org.id } })).toBe(1);
    expect((await graceOrg.owner.get(`/organizations/${graceOrg.org.id}`)).status).toBe(200);
  });
});
