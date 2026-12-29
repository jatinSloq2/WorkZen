'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { guideFor } from '@/features/help/topic';
import { workspacePath } from '@/features/navigation/nav';

export function PageHelpLink({ slug }: { slug: string }) {
  const id = guideFor(usePathname());
  if (!id) return null;
  return (
    <Link
      href={workspacePath(slug, `/help/${id}`)}
      className="mb-2 block text-[13px] font-semibold text-link hover:underline"
    >
      Help for this page
    </Link>
  );
}
