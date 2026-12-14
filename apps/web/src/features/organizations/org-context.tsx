'use client';

import * as React from 'react';
import type { OrganizationSummaryDto, Permission } from '@work/shared';
import { can as roleCan } from '@work/shared';

type OrgContextValue = {
  organization: OrganizationSummaryDto;
  /** For showing or hiding controls. The API checks every permission again. */
  can: (permission: Permission) => boolean;
};

const OrgContext = React.createContext<OrgContextValue | null>(null);

export function OrgProvider({
  organization,
  children,
}: {
  organization: OrganizationSummaryDto;
  children: React.ReactNode;
}) {
  const value = React.useMemo<OrgContextValue>(
    () => ({ organization, can: (p) => roleCan(organization.role, p) }),
    [organization],
  );
  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}

export function useOrg(): OrgContextValue {
  const ctx = React.useContext(OrgContext);
  if (!ctx) throw new Error('useOrg must be used inside a workspace route');
  return ctx;
}
