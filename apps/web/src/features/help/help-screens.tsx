'use client';

import { ArrowLeft, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { SearchInput } from '@/components/ui/search-input';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { GUIDES, type Guide } from './guides';

/** The guides for what this person's menu shows. */
function useGuides(): Guide[] {
  const { can } = useOrg();
  return GUIDES.filter((g) => !g.permission || can(g.permission));
}

const textOf = (g: Guide) =>
  [g.title, g.summary, ...g.sections.flatMap((s) => [s.title, ...s.steps])]
    .join(' ')
    .toLowerCase();

export function HelpIndex() {
  const { organization } = useOrg();
  const [search, setSearch] = useState('');
  const words = search.trim().toLowerCase();
  const found = useGuides().filter((g) => textOf(g).includes(words));
  const groups = [...new Set(found.map((g) => g.group))];

  return (
    <PageContainer>
      <PageHeader title="Help" description="How to use each part of Workhuddle." />
      <SearchInput
        value={search}
        onChange={setSearch}
        label="Search help"
        placeholder="Search help, for example “time off”"
      />
      {found.length === 0 && <EmptyState title="Nothing matches" />}
      {groups.map((group) => (
        <section key={group} aria-label={group} className="space-y-3">
          <h2 className="font-semibold">{group}</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {found
              .filter((g) => g.group === group)
              .map((g) => (
                <Link
                  key={g.id}
                  href={workspacePath(organization.slug, `/help/${g.id}`)}
                  className="block rounded-card"
                >
                  <Card className="h-full hover:border-border-strong">
                    <CardHeader>
                      <CardTitle>{g.title}</CardTitle>
                      <CardDescription>{g.summary}</CardDescription>
                    </CardHeader>
                  </Card>
                </Link>
              ))}
          </div>
        </section>
      ))}
    </PageContainer>
  );
}

export function HelpTopic({ id }: { id: string }) {
  const { organization } = useOrg();
  const guide = useGuides().find((g) => g.id === id);

  return (
    <PageContainer className="max-w-3xl">
      <Button variant="ghost" size="sm" asChild>
        <Link href={workspacePath(organization.slug, '/help')}>
          <ArrowLeft className="size-4" aria-hidden /> All help
        </Link>
      </Button>
      <PageHeader title={guide?.title ?? 'Help'} description={guide?.summary} />
      {!guide && <Alert variant="info">There is no guide for that.</Alert>}
      {guide?.sections.map((section) => (
        <Card key={section.title}>
          <CardHeader>
            <CardTitle>{section.title}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="list-disc space-y-1.5 pl-5 text-[13px]">
              {section.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
      {guide && guide.path !== undefined && (
        <Button asChild>
          <Link href={workspacePath(organization.slug, guide.path)}>
            Open {guide.title} <ArrowRight className="size-4" aria-hidden />
          </Link>
        </Button>
      )}
    </PageContainer>
  );
}
