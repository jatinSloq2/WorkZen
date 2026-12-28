'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ApiKeysCard } from '@/features/api-keys/api-keys-card';
import { CalendarFeedsCard } from '@/features/calendar-feeds/calendar-feeds-card';
import { GithubCard } from '@/features/github/github-card';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { WebhooksCard } from '@/features/webhooks/webhooks-card';
import { APPS, type AppId } from './catalog';
import { GithubConnection } from './github-connection';
import { OwnersOnly } from './integrations-screen';
import { useAppStatus } from './use-app-status';

function Panel({ app }: { app: AppId }) {
  const status = useAppStatus(true);
  switch (app) {
    case 'github':
      return (
        <>
          <GithubConnection />
          <GithubCard />
        </>
      );
    case 'webhooks':
      return <WebhooksCard />;
    case 'api':
      return <ApiKeysCard />;
    case 'calendar':
      return <CalendarFeedsCard />;
    case 'google':
      return (
        <Alert variant="info">
          {status.google
            ? 'Google sign-in is available to everyone on this server.'
            : 'Google sign-in is not set up on this server.'}
        </Alert>
      );
    default:
      return <Alert variant="info">This integration is not available yet.</Alert>;
  }
}

export function IntegrationDetail({ id }: { id: string }) {
  const { organization, can } = useOrg();
  const back = workspacePath(organization.slug, '/integrations');
  const app = APPS.find((a) => a.id === id);

  return (
    <PageContainer className="max-w-3xl">
      <Button variant="ghost" size="sm" asChild>
        <Link href={back}>
          <ArrowLeft className="size-4" aria-hidden /> All integrations
        </Link>
      </Button>
      <PageHeader title={app?.name ?? 'Integration'} description={app?.summary} />
      {!can('integrations.manage') ? (
        <OwnersOnly />
      ) : !app ? (
        <Alert variant="error">There is no integration with that name.</Alert>
      ) : (
        <>
          {'steps' in app && (
            <Card>
              <CardHeader>
                <CardTitle>How it works</CardTitle>
              </CardHeader>
              <CardContent>
                <ol className="list-decimal space-y-1 pl-5 text-[13px]">
                  {app.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          )}
          <Panel app={app.id} />
        </>
      )}
    </PageContainer>
  );
}
