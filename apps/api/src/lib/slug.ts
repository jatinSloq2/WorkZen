import { randomBytes } from 'node:crypto';

/** "Acme & Sons, Ltd." becomes "acme-sons-ltd". Always 3 to 40 characters. */
export function slugify(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  if (base.length >= 3) return base;
  return base ? `${base}-hq` : 'workspace';
}

/** The base, then base-2 to base-6, then a random suffix. */
export function slugCandidates(base: string): string[] {
  const numbered = [2, 3, 4, 5, 6].map((n) => `${base}-${n}`);
  return [base, ...numbered, `${base}-${randomBytes(3).toString('hex')}`];
}
