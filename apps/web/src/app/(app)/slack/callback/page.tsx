'use client';

import { useEffect, useRef, useState } from 'react';
import { PageContainer } from '@/components/layout/page';
import { LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { slackApi } from '@/features/slack/api';
import { integrationPath } from '@/features/integrations/return-path';

/** Where Slack sends the person back after they allow the app. */
export default function SlackCallbackPage() {
  const [error, setError] = useState<string>();
  const sent = useRef(false);

  useEffect(() => {
    // The code works once, so it is sent once.
    if (sent.current) return;
    sent.current = true;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    let orgId: string | undefined;
    try {
      const body = state!.split('.')[0]!.replace(/-/g, '+').replace(/_/g, '/');
      orgId = (JSON.parse(atob(body)) as { o: string }).o;
    } catch {
      orgId = undefined;
    }
    if (!code || !state || !orgId) {
      setError('Slack was not connected. Start again from Integrations.');
      return;
    }
    window.history.replaceState(null, '', window.location.pathname);
    slackApi
      .connect(orgId, { code, state })
      .then(async () => window.location.replace(await integrationPath(orgId, 'slack')))
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <PageContainer className="max-w-xl">
      {error ? <Alert variant="error">{error}</Alert> : <LoadingState />}
    </PageContainer>
  );
}
