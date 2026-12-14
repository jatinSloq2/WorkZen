import { hash, verify } from '@node-rs/argon2';

// Argon2id, OWASP minimum profile (19 MiB, 2 passes, 1 lane).
const options = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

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
