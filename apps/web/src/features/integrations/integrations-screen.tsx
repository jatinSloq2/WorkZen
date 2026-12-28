'use client';

import { ChevronRight, Plug } from 'lucide-react';
import Link from 'next/link';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { APPS } from './catalog';
import { useAppStatus } from './use-app-status';

export function OwnersOnly() {
  return (
    <Card>
      <EmptyState
        icon={Plug}
        title="Only owners and admins manage integrations"
        description="Ask an owner or admin of this workspace."
      />
    </Card>
  );
}

/** One card for each integration. Its details and settings are on its own page. */
export function IntegrationsScreen() {
  const { organization, can } = useOrg();
  const allowed = can('integrations.manage');
  const status = useAppStatus(allowed);

  return (
    <PageContainer>
      <PageHeader title="Integrations" />
      {!allowed ? (
        <OwnersOnly />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {APPS.map((app) => {
            const soon = 'soon' in app;
            const card = (
              <Card className={soon ? 'h-full opacity-70' : 'h-full hover:border-border-strong'}>
                <CardHeader>
                  <CardTitle>
                    <span className="flex items-center gap-2">
                      <app.icon className="size-5 shrink-0" aria-hidden />
                      {app.name}
                    </span>
                  </CardTitle>
                  <CardDescription>{app.summary}</CardDescription>
                </CardHeader>
                <CardContent className="flex items-center justify-between gap-3">
                  <Badge tone={status[app.id] ? 'success' : 'neutral'}>
                    {soon ? 'Coming later' : status[app.id] ? 'On' : 'Off'}
                  </Badge>
                  {!soon && <ChevronRight className="size-4 text-subtle" aria-hidden />}
                </CardContent>
              </Card>
            );
            return soon ? (
              <div key={app.id}>{card}</div>
            ) : (
              <Link
                key={app.id}
                href={workspacePath(organization.slug, `/integrations/apps/${app.id}`)}
                className="block rounded-card"
              >
                {card}
              </Link>
            );
          })}
        </div>
      )}
    </PageContainer>
  );
}
