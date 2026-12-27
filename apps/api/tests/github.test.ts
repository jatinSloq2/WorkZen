import { createHmac } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { issueKeysIn, suggestedBranch } from '../src/modules/github/github.keys';
import * as integrations from '../src/modules/integrations/integrations.service';
import { makeIssue, world, type World } from './accountability-helpers';
import { app, resetDatabase } from './helpers';

beforeEach(resetDatabase);

async function setup(w: World) {
  await w.owner.put(`${w.base}/integrations/settings/github`, { enabled: true }).expect(200);
  const { user, organization, ...membership } = await prisma.organizationMember.findFirstOrThrow({
    where: { organizationId: w.org.id, role: 'owner' },
    include: { user: true, organization: true },
  });
  const connection = await integrations.createConnection(
    { user, organization, membership },
    { kind: 'github', config: { installationId: 77 } },
  );
  const installation = await prisma.githubInstallation.create({
    data: {
      organizationId: w.org.id,
      connectionId: connection.id,
      installationId: 77n,
      accountLogin: 'acme',
    },
  });
  const repository = await prisma.githubRepository.create({
    data: {
      organizationId: w.org.id,
      installationRowId: installation.id,
      githubId: 5n,
      fullName: 'acme/web',
    },
  });
  await w.owner
    .post(`${w.base}/github/projects/${w.web.id}`, { repositoryId: repository.id })
    .expect(200);
  return repository;
}

let delivery = 0;
function send(event: string, payload: object, secret = 'test-webhook-secret') {
  const body = JSON.stringify({ installation: { id: 77 }, repository: { id: 5, full_name: 'acme/web' }, ...payload });
  return request(app)
    .post('/api/v1/webhooks/github')
    .set('content-type', 'application/json')
    .set('x-github-event', event)
    .set('x-github-delivery', `d-${++delivery}`)
    .set('x-hub-signature-256', `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`)
    .send(body);
}

describe('github keys', () => {
  it('finds keys and suggests a branch name', () => {
    expect(issueKeysIn('feature/web-12-fix', 'Closes APP-3').map((k) => k.projectKey)).toEqual([
      'WEB',
      'APP',
    ]);
    expect(suggestedBranch('WEB-12', 'Fix: login redirect!')).toBe('WEB-12-fix-login-redirect');
  });
});

describe('github link', () => {
  it('links a branch and a pull request by key, and removes them on unlink', async () => {
    const w = await world();
    const repository = await setup(w);
    const issue = await makeIssue(w, w.web.id);
    await send('push', { ref: `refs/heads/${issue.key}-fix` }).expect(202);
    await send('pull_request', {
      pull_request: {
        number: 4,
        title: 'Fix it',
        body: null,
        state: 'open',
        html_url: 'https://github.com/acme/web/pull/4',
        updated_at: '2027-01-01T00:00:00Z',
        user: { login: 'ada' },
        head: { ref: `${issue.key}-fix`, repo: { id: 5 } },
      },
    }).expect(202);
    const panel = () => w.ann.client.get(`${w.base}/github/issues/${issue.key}`).expect(200);
    expect((await panel()).body.data).toMatchObject({
      branches: [{ name: `${issue.key}-fix`, source: 'automatic' }],
      pullRequests: [{ number: 4, state: 'open', author: 'ada' }],
    });

    await w.owner.delete(`${w.base}/github/projects/${w.web.id}/${repository.id}`).expect(200);
    expect((await panel()).body.data.available).toBe(false);
    expect(await prisma.issueBranch.count()).toBe(0);
  });

  it('refuses a bad signature and ignores a suspended workspace', async () => {
    const w = await world();
    await setup(w);
    const issue = await makeIssue(w, w.web.id);
    const ref = `refs/heads/${issue.key}`;
    await send('push', { ref }, 'wrong').expect(401);
    await prisma.organization.update({ where: { id: w.org.id }, data: { suspendedAt: new Date() } });
    await send('push', { ref }).expect(202);
    expect(await prisma.issueBranch.count()).toBe(0);
  });
});
