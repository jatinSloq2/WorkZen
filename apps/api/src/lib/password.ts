import { hash, verify } from '@node-rs/argon2';

// Argon2id, OWASP minimum profile (19 MiB, 2 passes, 1 lane).
const PRODUCTION_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
// The API tests sign up and sign in hundreds of people; at the production cost that dominated the
// run. Argon2's own floor (8 KiB, 1 pass) is plenty to check that hashing and verifying work.
// Only NODE_ENV=test selects it, and vitest is what sets that. Hashes carry their own parameters,
// so a hash made under one profile still verifies under the other.
const TEST_OPTIONS = { memoryCost: 8, timeCost: 1, parallelism: 1 } as const;

/** The hashing cost for an environment. Anything but `test` gets the production cost. */
export function argonOptions(nodeEnv: string | undefined) {
  return nodeEnv === 'test' ? TEST_OPTIONS : PRODUCTION_OPTIONS;
}

const options = argonOptions(process.env.NODE_ENV);

export function hashPassword(password: string): Promise<string> {
  return hash(password, options);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

let dummy: Promise<string> | undefined;
/** A real hash to verify against when the user does not exist, so timing does not reveal it. */
export function getDummyHash(): Promise<string> {
  return (dummy ??= hashPassword('not-a-real-password'));
}
