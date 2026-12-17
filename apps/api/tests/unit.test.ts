import { describe, expect, it } from 'vitest';
import { generateToken, hashToken } from '../src/lib/crypto';
import { argonOptions, hashPassword, verifyPassword } from '../src/lib/password';

describe('tokens', () => {
  it('generates unique, long, url-safe tokens', () => {
    const a = generateToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateToken()).not.toBe(a);
  });

  it('hashes deterministically to 64 hex characters, never the raw token', () => {
    const token = generateToken();
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).not.toContain(token);
  });
});

describe('passwords', () => {
  it('hashes with argon2id and verifies', async () => {
    const hash = await hashPassword('s3cret-passphrase');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 's3cret-passphrase')).toBe(true);
    expect(await verifyPassword(hash, 'wrong')).toBe(false);
  });

  it('uses the cheap profile only under NODE_ENV=test, never the production one', () => {
    // Production hashing is unchanged: OWASP minimum, 19 MiB and 2 passes.
    for (const env of ['production', 'development', undefined, '', 'staging', 'Test']) {
      expect(argonOptions(env)).toEqual({ memoryCost: 19456, timeCost: 2, parallelism: 1 });
    }
    const cheap = argonOptions('test');
    expect(cheap.memoryCost).toBeLessThan(19456);
    expect(cheap.timeCost).toBe(1);
  });

  it('hashes with the cheap profile in this run, and verifies a production-cost hash', async () => {
    // vitest sets NODE_ENV=test, so this run uses the cheap profile.
    expect(process.env.NODE_ENV).toBe('test');
    const hash = await hashPassword('s3cret-passphrase');
    expect(hash).toContain('m=8,t=1,p=1');
    // A hash made with the production parameters still verifies: the parameters live in the hash.
    const { hash: argonHash } = await import('@node-rs/argon2');
    const production = await argonHash('s3cret-passphrase', argonOptions('production'));
    expect(production).toContain('m=19456,t=2,p=1');
    expect(await verifyPassword(production, 's3cret-passphrase')).toBe(true);
  });

  it('treats a malformed hash as a failed check, not an error', async () => {
    expect(await verifyPassword('not-a-hash', 'anything')).toBe(false);
  });
});
