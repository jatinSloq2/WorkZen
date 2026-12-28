/** The few Slack calls we make. The host is fixed, so no address comes from a user. */
import { env } from '../../config/env';
import { AppError } from '../../lib/errors';

export class SlackError extends Error {
  constructor(readonly code: string) {
    super(`Slack: ${code}`);
  }
}

export const slackConfigured = () => Boolean(env.SLACK_CLIENT_ID && env.SLACK_CLIENT_SECRET);
export const redirectUri = () => `${env.WEB_ORIGIN}/slack/callback`;

async function call<T>(method: string, token: string | null, params: Record<string, string>) {
  const res = await fetch(`https://slack.com/api/${method}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new SlackError(`http_${res.status}`);
  const json = (await res.json()) as { ok: boolean; error?: string };
  if (!json.ok) throw new SlackError(json.error ?? 'unknown');
  return json as T;
}

export type Channel = { id: string; name: string; isPrivate: boolean };

/** A test replaces these. */
export const slack = {
  async exchange(code: string) {
    const result = await call<{ access_token: string; team: { id: string; name: string } }>(
      'oauth.v2.access',
      null,
      {
        client_id: env.SLACK_CLIENT_ID!,
        client_secret: env.SLACK_CLIENT_SECRET!,
        code,
        redirect_uri: redirectUri(),
      },
    ).catch(() => {
      throw new AppError(502, 'SLACK_FAILED', 'Slack did not accept the connection. Try again.');
    });
    return { token: result.access_token, teamId: result.team.id, team: result.team.name };
  },

  async channels(token: string): Promise<Channel[]> {
    const all: Channel[] = [];
    let cursor = '';
    for (let page = 0; page < 10; page++) {
      const result = await call<{
        channels: { id: string; name: string; is_private: boolean; is_member: boolean }[];
        response_metadata?: { next_cursor?: string };
      }>('conversations.list', token, {
        types: 'public_channel,private_channel',
        exclude_archived: 'true',
        limit: '200',
        cursor,
      });
      all.push(
        ...result.channels
          .filter((c) => !c.is_private || c.is_member)
          .map((c) => ({ id: c.id, name: c.name, isPrivate: c.is_private })),
      );
      cursor = result.response_metadata?.next_cursor ?? '';
      if (!cursor) break;
    }
    return all.sort((a, b) => a.name.localeCompare(b.name));
  },

  /** Only an exact email match, so a mention is never a guess. */
  async userByEmail(token: string, email: string): Promise<string | null> {
    try {
      const result = await call<{ user: { id: string } }>('users.lookupByEmail', token, { email });
      return result.user.id;
    } catch {
      return null;
    }
  },

  async post(token: string, channel: string, text: string) {
    await call('chat.postMessage', token, { channel, text, unfurl_links: 'false' });
  },
};
