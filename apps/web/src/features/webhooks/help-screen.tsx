'use client';

import Link from 'next/link';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';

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

export function WebhookHelpScreen() {
  const { organization } = useOrg();

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader title="Receiving webhooks" description="Check the signature, then act." />

      <Section title="1. Add your address">
        <p>
          On{' '}
          <Link
            href={workspacePath(organization.slug, '/integrations')}
            className="text-link hover:underline"
          >
            Integrations
          </Link>
          , turn webhooks on and add an https address. Copy the signing secret when it appears.
        </p>
      </Section>

      <Section title="2. Check every request">
        <p>
          The header <code className="font-mono">x-workhuddle-signature</code> looks like{' '}
          <code className="font-mono">t=1767000000,v1=abc…</code>. Sign the time, a dot and the raw
          body with your secret, and compare. Refuse requests older than five minutes.
        </p>
        <Code>{`import { createHmac, timingSafeEqual } from 'node:crypto';

export function isFromWorkhuddle(header, rawBody, secret) {
  const [, t, v1] = /^t=(\\d+),v1=([0-9a-f]{64})$/.exec(header ?? '') ?? [];
  if (!t || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = createHmac('sha256', secret).update(t + '.' + rawBody).digest();
  return timingSafeEqual(expected, Buffer.from(v1, 'hex'));
}`}</Code>
      </Section>

      <Section title="3. Answer quickly">
        <p>
          Answer with a 2xx status within 10 seconds. Otherwise the event is sent again after 1
          minute, 5 minutes, 30 minutes, 2 hours and 12 hours. Redirects are not followed. After 20
          failures in a row the webhook is paused.
        </p>
        <p>
          An event can arrive more than once. Use{' '}
          <code className="font-mono">x-workhuddle-event-id</code> to ignore repeats.
        </p>
      </Section>

      <Section title="What is sent">
        <Code>{`{
  "id": "event id",
  "type": "issue.status_changed",
  "createdAt": "2026-12-26T10:00:00.000Z",
  "organizationId": "…",
  "project": { "id": "…", "key": "WEB" },
  "issue": { "id": "…", "key": "WEB-12", "title": "Fix the login page" },
  "actor": { "id": "member id", "name": "Ada" },
  "data": { "from": "To Do", "to": "In Progress" }
}`}</Code>
        <p>Descriptions, comment text, reasons and email addresses are never sent.</p>
      </Section>
    </PageContainer>
  );
}
