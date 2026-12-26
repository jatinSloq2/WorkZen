import { API_SCOPES, READ_SCOPES, type ApiKeyDto, type ApiScope } from './api';

export const SCOPE_LABELS: Record<ApiScope, string> = {
  'issues:read': 'Read issues',
  'issues:write': 'Create, edit and move issues',
  'projects:read': 'Read projects',
  'members:read': 'Read member names and roles',
  'comments:write': 'Add comments',
};

/** Owners and admins may choose any scope. Everyone else makes read-only keys. */
export const scopesFor = (manages: boolean): readonly ApiScope[] =>
  manages ? API_SCOPES : READ_SCOPES;

export const EXPIRY_OPTIONS = [
  { value: '', label: 'Never' },
  { value: '30', label: 'In 30 days' },
  { value: '90', label: 'In 90 days' },
  { value: '365', label: 'In 1 year' },
];

export const expiryFromDays = (days: string, now = new Date()): string | null =>
  days ? new Date(now.getTime() + Number(days) * 86_400_000).toISOString() : null;

export type KeyState = 'active' | 'expired' | 'revoked';

export function keyState(
  key: Pick<ApiKeyDto, 'revokedAt' | 'expiresAt'>,
  now = new Date(),
): KeyState {
  if (key.revokedAt) return 'revoked';
  if (key.expiresAt && new Date(key.expiresAt) <= now) return 'expired';
  return 'active';
}
