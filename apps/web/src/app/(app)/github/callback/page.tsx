'use client';

import { useEffect, useRef, useState } from 'react';
import { PageContainer } from '@/components/layout/page';
import { LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { githubApi } from '@/features/github/api';
import { integrationPath } from '@/features/integrations/return-path';

/** Where GitHub sends the person back after installing the app. */
export default function GithubCallbackPage() {
  const [error, setError] = useState<string>();
  const sent = useRef(false);

  useEffect(() => {
    // The code works once, so it is sent once.
    if (sent.current) return;
    sent.current = true;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    const installationId = Number(params.get('installation_id'));
    let orgId: string | undefined;
    try {
      const body = state!.split('.')[0]!.replace(/-/g, '+').replace(/_/g, '/');
      orgId = (JSON.parse(atob(body)) as { o: string }).o;
    } catch {
      orgId = undefined;
    }
    if (!code || !state || !installationId || !orgId) {
      setError('GitHub sent no connection details. Start again from Integrations.');
      return;
    }
    // The one-time code leaves the address bar, so it is not sent on as the referrer and logged.
    window.history.replaceState(null, '', window.location.pathname);
    githubApi
      .connect(orgId, { code, state, installationId })
      .then(async () => window.location.replace(await integrationPath(orgId, 'github')))
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <PageContainer className="max-w-xl">
      {error ? <Alert variant="error">{error}</Alert> : <LoadingState />}
    </PageContainer>
  );
}
