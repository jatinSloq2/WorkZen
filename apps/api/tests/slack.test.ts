import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import * as integrations from '../src/modules/integrations/integrations.service';
import { slack, SlackError } from '../src/modules/slack/slack.client';
import { deliverSlack } from '../src/modules/slack/slack.deliver';
import { makeIssue, world, type World } from './accountability-helpers';
import { lastEmailTo, resetDatabase } from './helpers';

const real = { post: slack.post, userByEmail: slack.userByEmail };
let posted: string[] = [];

beforeEach(async () => {
  await resetDatabase();
  posted = [];
  slack.post = async (_token, _channel, text) => void posted.push(text);
  slack.userByEmail = async () => 'U1';
});
afterEach(() => Object.assign(slack, real));

async function link(w: World, events: string[]) {
  await w.owner.put(`${w.base}/integrations/settings/slack`, { enabled: true }).expect(200);
  const { user, organization, ...membership } = await prisma.organizationMember.findFirstOrThrow({
    where: { organizationId: w.org.id, role: 'owner' },
    include: { user: true, organization: true },
  });
  const connection = await integrations.createConnection(
    { user, organization, membership },
    { kind: 'slack', config: { teamId: 'T1', team: 'Acme' }, secret: 'xoxb-test' },
  );
  await prisma.slackChannelLink.create({
    data: {
      organizationId: w.org.id,
      projectId: w.web.id,
      connectionId: connection.id,
      channelId: 'C1',
      channelName: 'web',
      events,
    },
  });
}
const later = () => new Date(Date.now() + 1000);

describe('slack', () => {
  it('posts a chosen event with a link and no description', async () => {
    const w = await world();
    await link(w, ['assigned']);
    await makeIssue(w, w.web.id, {
      title: 'Fix <login>',
      description: 'private words',
      assigneeId: w.ann.membershipId,
    });
    await deliverSlack(later());
    expect(posted).toHaveLength(1);
    expect(posted[0]).toContain('Fix &lt;login&gt;');
    expect(posted[0]).toContain('/issues/');
    expect(posted[0]).not.toContain('private words');
  });

  it('posts nothing while the workspace is suspended', async () => {
    const w = await world();
    await link(w, ['assigned']);
    await makeIssue(w, w.web.id, { assigneeId: w.ann.membershipId });
    await prisma.organization.update({ where: { id: w.org.id }, data: { suspendedAt: new Date() } });
    await deliverSlack(later());
    expect(posted).toHaveLength(0);
  });

  it('tells the owner when the channel is gone', async () => {
    const w = await world();
    await link(w, ['assigned']);
    slack.post = async () => {
      throw new SlackError('channel_not_found');
    };
    await makeIssue(w, w.web.id, { assigneeId: w.ann.membershipId });
    await deliverSlack(later());
    expect(lastEmailTo('owner@example.com')?.subject).toContain('Slack needs attention');
  });
});
