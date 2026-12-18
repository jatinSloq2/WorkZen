'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { PageContainer, PageHeader } from '@/components/layout/page';
import {
  DataExportCard,
  SessionsCard,
  TwoFactorCard,
} from '@/features/security/security-settings';

export default function SecurityPage() {
  return (
    <PageContainer className="max-w-3xl">
      <Link
        href="/profile"
        className="inline-flex items-center gap-1 text-[13px] text-link underline-offset-4 hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden /> Profile
      </Link>
      <PageHeader
        title="Security"
        description="Protect your account, see where you’re signed in, and take your data with you."
      />
      <TwoFactorCard />
      <SessionsCard />
      <DataExportCard />
    </PageContainer>
  );
}
