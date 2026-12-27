/** The few calls we make to GitHub. Both hosts are fixed, so no address comes from a user. */
import { createSign } from 'node:crypto';
import { AppError } from '../../lib/errors';
import { requireGithub } from './github.config';

export type Repository = { id: number; fullName: string; private: boolean };

const failed = () => new AppError(502, 'GITHUB_FAILED', 'GitHub did not answer. Try again.');
const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

function appJwt() {
  const { appId, privateKey } = requireGithub();
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iat: now - 60, exp: now + 540, iss: appId })}`;
  return `${body}.${createSign('RSA-SHA256').update(body).sign(privateKey, 'base64url')}`;
}

async function call<T>(url: string, token: string | null, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      'content-type': 'application/json',
      'user-agent': 'Workhuddle',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {
    throw failed();
  });
  if (!res.ok) throw failed();
  return (await res.json()) as T;
}

/** Installation tokens live for an hour and are kept in memory only. */
const tokens = new Map<number, { token: string; until: number }>();

async function installationToken(installationId: number) {
  const known = tokens.get(installationId);
  if (known && known.until > Date.now()) return known.token;
  const made = await call<{ token: string }>(
    `https://api.github.com/app/installations/${installationId}/access_tokens`,
    appJwt(),
    { method: 'POST' },
  );
  tokens.set(installationId, { token: made.token, until: Date.now() + 50 * 60_000 });
  return made.token;
}

/** A test replaces these. */
export const github = {
  /** The account of the installation, only if the person who just signed in can access it. */
  async installationOfUser(code: string, installationId: number): Promise<string | null> {
    const { clientId, clientSecret } = requireGithub();
    const { access_token: token } = await call<{ access_token?: string }>(
      'https://github.com/login/oauth/access_token',
      null,
      {
        method: 'POST',
        body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code }),
      },
    );
    if (!token) return null;
    for (let page = 1; page <= 5; page++) {
      const { installations } = await call<{
        installations: { id: number; account: { login: string } }[];
      }>(`https://api.github.com/user/installations?per_page=100&page=${page}`, token);
      const found = installations.find((i) => i.id === installationId);
      if (found) return found.account.login;
      if (installations.length < 100) break;
    }
    return null;
  },

  async repositories(installationId: number): Promise<Repository[]> {
    const token = await installationToken(installationId);
    const all: Repository[] = [];
    for (let page = 1; page <= 10; page++) {
      const { repositories } = await call<{
        repositories: { id: number; full_name: string; private: boolean }[];
      }>(`https://api.github.com/installation/repositories?per_page=100&page=${page}`, token);
      all.push(...repositories.map((r) => ({ id: r.id, fullName: r.full_name, private: r.private })));
      if (repositories.length < 100) break;
    }
    return all;
  },

  async branches(installationId: number, fullName: string): Promise<string[]> {
    const token = await installationToken(installationId);
    const all: string[] = [];
    for (let page = 1; page <= 3; page++) {
      const rows = await call<{ name: string }[]>(
        `https://api.github.com/repos/${fullName}/branches?per_page=100&page=${page}`,
        token,
      );
      all.push(...rows.map((r) => r.name));
      if (rows.length < 100) break;
    }
    return all;
  },
};
