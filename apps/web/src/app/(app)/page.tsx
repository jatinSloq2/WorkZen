'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { LoadingState } from '@/components/layout/states';
import { lastWorkspace, useOrganizations } from '@/features/organizations/hooks';

/** Sends people to the workspace they used last, or to creating their first. */
export default function HomeRedirect() {
  const router = useRouter();
  const { data: orgs } = useOrganizations();

  useEffect(() => {
    if (!orgs) return;
    if (orgs.length === 0) return router.replace('/new-workspace');
    const last = lastWorkspace();
    const target = orgs.find((o) => o.slug === last) ?? orgs[0]!;
    router.replace(`/w/${target.slug}`);
  }, [orgs, router]);

  return <LoadingState className="min-h-[50dvh]" />;
}
