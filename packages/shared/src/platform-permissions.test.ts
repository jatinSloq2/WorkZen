import { describe, expect, it } from 'vitest';
import { PLATFORM_PERMISSIONS, PLATFORM_ROLES, canPlatform, type PlatformPermission } from './platform-permissions';
import { PERMISSIONS } from './permissions';

describe('platform permissions', () => {
  const table: [PlatformPermission, boolean, boolean][] = [
    ['platform.view', true, true],
    ['platform.suspend', false, true],
    ['platform.mail', false, true],
    ['platform.billing', false, true],
  ];

  it.each(table)('%s: viewer %s, operator %s', (permission: PlatformPermission, viewer: boolean, operator: boolean) => {
    expect(canPlatform('viewer', permission)).toBe(viewer);
    expect(canPlatform('operator', permission)).toBe(operator);
  });

  it('lists exactly the permissions the table above covers', () => {
    expect(Object.keys(PLATFORM_PERMISSIONS).sort()).toEqual(table.map((r) => r[0]).sort());
    expect(PLATFORM_ROLES).toEqual(['viewer', 'operator']);
  });

  it('refuses anything that is not a platform role, organization roles included', () => {
    for (const role of ['owner', 'admin', 'manager', 'employee', 'viewer2', '', null, undefined]) {
      expect(canPlatform(role as string, 'platform.view')).toBe(false);
      expect(canPlatform(role as string, 'platform.suspend')).toBe(false);
    }
  });

  it('is separate from the organization permission list', () => {
    for (const key of Object.keys(PLATFORM_PERMISSIONS)) {
      expect(Object.keys(PERMISSIONS)).not.toContain(key);
    }
  });
});
