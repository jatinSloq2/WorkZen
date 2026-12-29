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
import { SlackCard } from '@/features/slack/slack-card';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { WebhooksCard } from '@/features/webhooks/webhooks-card';
import { APPS, type AppId } from './catalog';
import { ConnectionCard } from './connection-card';
import { OwnersOnly } from './integrations-screen';

function Panel({ app }: { app: AppId }) {
  switch (app) {
    case 'github':
      return (
        <>
          <ConnectionCard kind="github" name="GitHub" />
          <GithubCard />
        </>
      );
    case 'slack':
      return (
        <>
          <ConnectionCard kind="slack" name="Slack" />
          <SlackCard />
        </>
      );
    case 'webhooks':
      return <WebhooksCard />;
    case 'api':
      return <ApiKeysCard />;
    case 'calendar':
      return <CalendarFeedsCard />;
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
              <CardContent className="space-y-3">
                <ol className="list-decimal space-y-1 pl-5 text-[13px]">
                  {app.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
                <Link
                  href={workspacePath(organization.slug, '/help/integrations')}
                  className="block text-[13px] text-link hover:underline"
                >
                  Help with integrations
                </Link>
              </CardContent>
            </Card>
          )}
          <Panel app={app.id} />
        </>
      )}
    </PageContainer>
  );
}
