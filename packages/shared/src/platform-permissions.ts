// Platform admin permissions. These are NOT the organization permissions in permissions.ts: they
// belong to the product owner's staff, who are not members of the customer's workspace and get no
// access to its data. Kept in their own module so the two lists can never be mixed up.

export const PLATFORM_ROLES = ['viewer', 'operator'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const PLATFORM_PERMISSIONS = {
  /** Read organizations (counts and metadata), service health, usage and the audit trail. */
  'platform.view': { viewer: true, operator: true },
  /** Suspend and reactivate an organization. */
  'platform.suspend': { viewer: false, operator: true },
  /** Connect, test and disconnect the Google account that sends platform email. */
  /** Edit plans and choose a workspace's plan. */
  'platform.billing': { viewer: false, operator: true },
  'platform.mail': { viewer: false, operator: true },
} as const satisfies Record<string, Record<PlatformRole, boolean>>;

export type PlatformPermission = keyof typeof PLATFORM_PERMISSIONS;

export const canPlatform = (role: string | null | undefined, permission: PlatformPermission): boolean =>
  (PLATFORM_ROLES as readonly string[]).includes(role ?? '') &&
  PLATFORM_PERMISSIONS[permission][role as PlatformRole] === true;
