'use client';

import type { OrganizationSummaryDto } from '@work/shared';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import * as React from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

/**
 * Shown while service staff have suspended a workspace. Members see the notice only: the API
 * answers 403 ORG_SUSPENDED to them anyway. The owner also sees the reason and keeps the data
 * export page (the only part of the workspace the API still serves them).
 */
export function SuspendedNotice({
  organization,
  children,
}: {
  organization: OrganizationSummaryDto;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isOwner = organization.role === 'owner';
  const exportPath = `/w/${organization.slug}/settings/data-export`;
  const onExport = pathname === exportPath;

  const notice = (
    <Alert variant="warning">
      <p className="font-semibold">This workspace is suspended</p>
      {isOwner ? (
        <>
          <p>
            Your data is kept and nothing has been deleted. Members cannot use the workspace until it
            is reactivated.
          </p>
          {organization.suspendedReason && (
            <p className="whitespace-pre-wrap break-words">
              Reason given: {organization.suspendedReason}
            </p>
          )}
          {!onExport && (
            <Button asChild size="sm" variant="secondary">
              <Link href={exportPath}>Export your data</Link>
            </Button>
          )}
        </>
      ) : (
        <p>Contact the workspace owner or support. Owners can still export their data.</p>
      )}
    </Alert>
  );

  return (
    <div className="space-y-4">
      <div className="px-4 pt-4 sm:px-8">{notice}</div>
      {isOwner && onExport ? children : null}
    </div>
  );
}
