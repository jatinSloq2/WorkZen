'use client';

import Link from 'next/link';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { useApiBase } from './use-api-base';

const Code = ({ children }: { children: string }) => (
  <pre className="overflow-x-auto rounded-card border border-border bg-elevated p-3 font-mono text-[12px]">
    <code>{children}</code>
  </pre>
);

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <Card>
    <CardHeader>
      <CardTitle>{title}</CardTitle>
    </CardHeader>
    <CardContent className="space-y-3 text-[13px] leading-relaxed">{children}</CardContent>
  </Card>
);

export function HelpScreen() {
  const { organization } = useOrg();
  const base = useApiBase();
  const page = workspacePath(organization.slug, '/api-keys');

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader title="Using the API" description="Make a key, send it, read your data." />

      <Section title="1. Create a key">
        <p>
          Open{' '}
          <Link href={page} className="text-link hover:underline">
            API keys
          </Link>{' '}
          and choose Create key. An owner or admin has to turn the API on first. Copy the key when
          it appears, because it is not shown again.
        </p>
        <p>
          A key acts as the person who made it. It stops working when that person leaves the
          workspace or the key is revoked or expires.
        </p>
      </Section>

      <Section title="2. Send it in the Authorization header">
        <Code>{`curl -H "Authorization: Bearer $WORKHUDDLE_KEY" \\
  "${base}/issues?limit=10"`}</Code>
        <p>
          Never put a key in the address. Such requests are refused. Keep keys out of your source
          code, and revoke any key that may have been seen by someone else.
        </p>
      </Section>

      <Section title="3. Create and move an issue">
        <p>
          These need the scopes for writing and commenting. Get project ids from{' '}
          <code className="font-mono">/projects</code> and status ids from{' '}
          <code className="font-mono">/meta</code>.
        </p>
        <Code>{`curl -X POST "${base}/issues" \\
  -H "Authorization: Bearer $WORKHUDDLE_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"projectId":"PROJECT_ID","title":"Fix the login page"}'

curl -X POST "${base}/issues/WEB-12/transition" \\
  -H "Authorization: Bearer $WORKHUDDLE_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"statusId":"STATUS_ID"}'

curl -X POST "${base}/issues/WEB-12/comments" \\
  -H "Authorization: Bearer $WORKHUDDLE_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"text":"Deployed to staging."}'`}</Code>
      </Section>

      <Section title="Pages, limits and errors">
        <p>
          Lists return <code className="font-mono">nextCursor</code>. Send it back as{' '}
          <code className="font-mono">cursor</code> to get the next page. A page holds up to 100
          items.
        </p>
        <p>
          Each key may make 600 requests an hour. Over that you get status 429 with a{' '}
          <code className="font-mono">Retry-After</code> header.
        </p>
        <p>
          Status 401 means the key is unknown, expired or revoked. Status 403 means the API is off,
          a scope is missing, or your role does not allow the action. Status 404 also covers things
          you cannot see.
        </p>
        <p>
          <Link href={`${page}/reference`} className="text-link hover:underline">
            See every endpoint in the reference
          </Link>
          .
        </p>
      </Section>
    </PageContainer>
  );
}
