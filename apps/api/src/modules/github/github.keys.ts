/** Finding issue keys in branch names and pull request text. */
const KEY = /(?<![A-Za-z0-9])([A-Za-z][A-Za-z0-9]{1,9})-(\d{1,9})(?![0-9])/g;

export const issueKeysIn = (...texts: (string | null | undefined)[]) => {
  const found = new Map<string, { projectKey: string; number: number }>();
  for (const [, key, number] of texts.filter(Boolean).join('\n').matchAll(KEY)) {
    const projectKey = key!.toUpperCase();
    found.set(`${projectKey}-${number}`, { projectKey, number: Number(number) });
    if (found.size === 20) break;
  }
  return [...found.values()];
};

/** `WEB-12-fix-login-redirect` */
export function suggestedBranch(key: string, title: string) {
  const slug = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '');
  return slug ? `${key}-${slug}` : key;
}
