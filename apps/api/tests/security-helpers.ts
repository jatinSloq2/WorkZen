import { vi } from 'vitest';
import { clock } from '../src/lib/clock';
import { totpAt } from '../src/lib/totp';
import { prisma } from '../src/lib/prisma';
import { ORIGIN, PASSWORD, client, signedInClient } from './helpers';

type Client = ReturnType<typeof client>;

// Every code the tests ask for comes from the next 30-second step, so a code is never a replay
// of the previous one and no test has to wait. The server reads the same clock.
let offsetMs = 0;
vi.spyOn(clock, 'now').mockImplementation(() => Date.now() + offsetMs);

/** A valid code from a step newer than any code handed out before. */
export function nextCode(secret: string): string {
  offsetMs += 30_000;
  return totpAt(secret, clock.now());
}

/** A well-formed code that is not valid in the current window. */
export function wrongCode(secret: string): string {
  const now = clock.now();
  const valid = new Set([-30_000, 0, 30_000].map((d) => totpAt(secret, now + d)));
  for (let n = 0; n < 1_000_000; n++) {
    const candidate = String((n * 7919 + 13) % 1_000_000).padStart(6, '0');
    if (!valid.has(candidate)) return candidate;
  }
  throw new Error('unreachable');
}

/** Turns two-factor on for a signed-in client. Returns the manual key and the recovery codes. */
export async function enableTwoFactor(c: Client, password = PASSWORD) {
  const start = await c.post('/auth/2fa/enroll', { password }).expect(200);
  const secret = start.body.data.enrollment.secret as string;
  const confirm = await c.post('/auth/2fa/confirm', { code: nextCode(secret) }).expect(200);
  return { secret, recoveryCodes: confirm.body.data.recoveryCodes as string[] };
}

/** A new account with two-factor on, signed in on one client. */
export async function twoFactorUser(email = 'tf@example.com', name = 'Tess Factor') {
  const c = await signedInClient(email, name);
  const factor = await enableTwoFactor(c);
  return { c, email, ...factor };
}

/** Password step of a login on a fresh client. */
export async function passwordLogin(email: string, password = PASSWORD, userAgent?: string) {
  const c = client();
  const req = c.agent.post('/api/v1/auth/login').set({ Origin: ORIGIN });
  if (userAgent) req.set('User-Agent', userAgent);
  const res = await req.send({ email, password });
  return { c, res };
}

export const sessionCount = async (email: string) =>
  prisma.session.count({ where: { user: { email }, revokedAt: null } });
