import { GUIDES } from './guides';

/** Pages that are part of another guide. */
const ALIASES: Record<string, string> = {
  'api-keys': 'integrations',
  recurring: 'issues',
  templates: 'projects',
};

/** The guide for the page at `pathname`, or null when there is none. */
export function guideFor(pathname: string): string | null {
  const match = /^\/w\/[^/]+(\/.*)?$/.exec(pathname);
  if (pathname === '/profile') return 'profile';
  if (!match) return null;
  const rest = (match[1] ?? '').replace(/\/$/, '');
  if (rest === '') return 'overview';
  // The longest path wins, so /settings/holidays is not taken for /settings.
  const found = GUIDES.filter(
    (g) => g.path && (rest === g.path || rest.startsWith(`${g.path}/`)),
  ).sort((a, b) => b.path!.length - a.path!.length)[0];
  return found?.id ?? ALIASES[rest.split('/')[1]!] ?? null;
}
