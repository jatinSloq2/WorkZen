import { beforeEach, describe, expect, it } from 'vitest';
import { handleOutboxEvent } from '../src/jobs/outbox';
import { openIntegrationSecret, sealIntegrationSecret } from '../src/lib/integration-secrets';
import { prisma } from '../src/lib/prisma';
import * as integrations from '../src/modules/integrations/integrations.service';
import { activityActions, addMember, createOrg, lastEmailTo, resetDatabase, signedInClient } from './helpers';

beforeEach(resetDatabase);

async function contextOf(organizationId: string, email: string) {
  const { user, organization, ...membership } = await prisma.organizationMember.findFirstOrThrow({
    where: { organizationId, user: { email } },
    include: { user: true, organization: true },
  });
  return { user, organization, membership };
}

async function setup() {
  const owner = await signedInClient();
  const org = await createOrg(owner);
  const base = `/organizations/${org.id}/integrations`;
  const admin = await addMember(owner, org.id, 'adm@example.com', 'admin');
  await owner.put(`${base}/settings/slack`, { enabled: true }).expect(200);
  const adminCtx = await contextOf(org.id, 'adm@example.com');
  const connection = await integrations.createConnection(adminCtx, {
    kind: 'slack',
    config: { workspace: 'Acme' },
    secret: 'xoxb-very-secret',
  });
  return { owner, admin, org, base, adminCtx, connection };
}

describe('integration secrets', () => {
  it('round trips and is bound to its context', () => {
    const sealed = sealIntegrationSecret('hello', 'a');
    expect(sealed).not.toContain('hello');
    expect(openIntegrationSecret(sealed, 'a')).toBe('hello');
    expect(() => openIntegrationSecret(sealed, 'b')).toThrow();
  });
});

describe('integration settings and connections', () => {
  it('is off by default and audits each change once', async () => {
    const owner = await signedInClient();
    const org = await createOrg(owner);
    const base = `/organizations/${org.id}/integrations`;
    const before = await owner.get(base).expect(200);
    expect(before.body.data.settings.every((s: { enabled: boolean }) => !s.enabled)).toBe(true);
    await expect(
      integrations.createConnection(await contextOf(org.id, 'ada@example.com'), { kind: 'slack' }),
    ).rejects.toMatchObject({ code: 'INTEGRATION_OFF' });
    await owner.put(`${base}/settings/slack`, { enabled: true }).expect(200);
    await owner.put(`${base}/settings/slack`, { enabled: true }).expect(200);
    expect((await activityActions(org.id)).filter((a) => a === 'integration.enabled')).toHaveLength(1);
  });

  it('never returns the secret, and disables and deletes with audit entries', async () => {
    const { owner, org, base, connection } = await setup();
    const list = await owner.get(base).expect(200);
    expect(JSON.stringify(list.body)).not.toContain('xoxb');
    expect(list.body.data.connections[0]).toMatchObject({ hasSecret: true, status: 'active' });
    const stored = await prisma.integrationConnection.findUniqueOrThrow({ where: { id: connection.id } });
    expect(stored.secret).not.toContain('xoxb');

    const off = await owner.post(`${base}/connections/${connection.id}/disable`).expect(200);
    expect(off.body.data).toMatchObject({ status: 'disabled', hasSecret: false });
    await owner.delete(`${base}/connections/${connection.id}`).expect(200);
    await owner.delete(`${base}/connections/${connection.id}`).expect(404);
    expect(await activityActions(org.id)).toEqual(
      expect.arrayContaining([
        'integration.connected',
        'integration.connection_disabled',
        'integration.disconnected',
      ]),
    );
  });

  it('refuses other roles and other workspaces', async () => {
    const { owner, org, base, connection } = await setup();
    const employee = await addMember(owner, org.id, 'emp@example.com', 'employee');
    await employee.client.get(base).expect(403);
    await employee.client.delete(`${base}/connections/${connection.id}`).expect(403);

    const stranger = await signedInClient('eve@example.com', 'Eve');
    const other = await createOrg(stranger, 'Other');
    await stranger.get(base).expect(404);
    await stranger.delete(`/organizations/${other.id}/integrations/connections/${connection.id}`).expect(404);
  });

  it('is unusable while the workspace is suspended or the integration is off', async () => {
    const { owner, org, base, connection } = await setup();
    const use = () => integrations.usableConnection(org.id, connection.id);
    expect(await use()).toMatchObject({ secret: 'xoxb-very-secret' });

    await prisma.organization.update({ where: { id: org.id }, data: { suspendedAt: new Date() } });
    expect(await use()).toBeNull();
    await prisma.organization.update({ where: { id: org.id }, data: { suspendedAt: null } });
    expect(await use()).not.toBeNull();

    await owner.put(`${base}/settings/slack`, { enabled: false }).expect(200);
    expect(await use()).toBeNull();
  });

  it('disables a removed member’s connections and tells the owner', async () => {
    const { owner, org, adminCtx, connection } = await setup();
    await owner.delete(`/organizations/${org.id}/members/${adminCtx.membership.id}`).expect(200);
    const row = await prisma.integrationConnection.findUniqueOrThrow({ where: { id: connection.id } });
    expect(row).toMatchObject({ status: 'disabled', secret: null, createdById: null });

    const event = await prisma.outboxEvent.findFirstOrThrow({
      where: { organizationId: org.id, type: 'integration.connections_disabled' },
    });
    await handleOutboxEvent(event.id);
    expect(lastEmailTo('ada@example.com')?.subject).toContain('Integrations turned off');
  });
});
