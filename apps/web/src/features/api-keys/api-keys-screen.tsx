'use client';

import { PageContainer, PageHeader } from '@/components/layout/page';
import { ApiKeysCard } from './api-keys-card';

export function ApiKeysScreen() {
  return (
    <PageContainer className="max-w-3xl">
      <PageHeader title="API keys" />
      <ApiKeysCard />
    </PageContainer>
  );
}
