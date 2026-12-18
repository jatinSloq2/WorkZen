import { randomInt } from 'node:crypto';
import { RECOVERY_CODE_COUNT } from '@work/shared';

// No 0, 1, i, l, o: easy to misread when typed from a printout.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const GROUP = 5;

/** One code, as shown to the person: xxxxx-xxxxx. */
export function generateRecoveryCode(): string {
  const pick = () => ALPHABET[randomInt(ALPHABET.length)]!;
  const group = () => Array.from({ length: GROUP }, pick).join('');
  return `${group()}-${group()}`;
}

export const generateRecoveryCodes = (count = RECOVERY_CODE_COUNT): string[] => {
  const codes = new Set<string>();
  while (codes.size < count) codes.add(generateRecoveryCode());
  return [...codes];
};

/** What is compared and hashed: lower case, no spaces or dashes. */
export const normalizeRecoveryCode = (input: string): string =>
  input.toLowerCase().replace(/[\s-]/g, '');

export const looksLikeRecoveryCode = (normalized: string): boolean =>
  new RegExp(`^[${ALPHABET}]{${GROUP * 2}}$`).test(normalized);
