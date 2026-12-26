'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { apiKeysApi, apiKeysKey, apiSettingsKey } from './api';

/**
 * The way to the API keys page for people who cannot open Integrations. Shown when they may make
 * a key, or still have one to revoke.
 */
export function ApiKeysLinkCard() {
  const { organization, can } = useOrg();
  const manages = can('integrations.manage');
  const settings = useQuery({
    queryKey: apiSettingsKey(organization.id),
    queryFn: () => apiKeysApi.settings(organization.id),
    enabled: !manages,
  });
  const keys = useQuery({
    queryKey: apiKeysKey(organization.id),
    queryFn: () => apiKeysApi.list(organization.id),
    enabled: !manages,
  });

  const mayCreate = Boolean(settings.data?.enabled && settings.data.personalKeys);
  if (manages || (!mayCreate && !keys.data?.length)) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>API keys</CardTitle>
        <CardDescription>Read your own data from scripts and other tools.</CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="secondary" asChild>
          <Link href={workspacePath(organization.slug, '/api-keys')}>Manage my API keys</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
