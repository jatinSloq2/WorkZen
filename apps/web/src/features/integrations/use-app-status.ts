'use client';

import { useQuery } from '@tanstack/react-query';
import { apiKeysApi, apiSettingsKey } from '@/features/api-keys/api';
import { calendarApi, calendarKey } from '@/features/calendar-feeds/api';
import { useOrg } from '@/features/organizations/org-context';
import { webhooksApi, webhookSettingsKey } from '@/features/webhooks/api';
import { api } from '@/lib/api-client';
import { integrationsApi, integrationsKey } from './api';

/** Which integrations are on, for the badges on the cards. */
export function useAppStatus(allowed: boolean): Partial<Record<string, boolean>> {
  const { organization } = useOrg();
  const id = organization.id;
  const overview = useQuery({
    queryKey: integrationsKey(id),
    queryFn: () => integrationsApi.overview(id),
    enabled: allowed,
  });
  const webhooks = useQuery({
    queryKey: webhookSettingsKey(id),
    queryFn: () => webhooksApi.settings(id),
    enabled: allowed,
  });
  const keys = useQuery({
    queryKey: apiSettingsKey(id),
    queryFn: () => apiKeysApi.settings(id),
    enabled: allowed,
  });
  const calendar = useQuery({
    queryKey: calendarKey(id),
    queryFn: () => calendarApi.overview(id),
    enabled: allowed,
  });
  const google = useQuery({
    queryKey: ['auth', 'google'],
    queryFn: () => api<{ enabled: boolean }>('/auth/google/status'),
    enabled: allowed,
  });
  return {
    github: overview.data?.settings.some((s) => s.kind === 'github' && s.enabled),
    webhooks: webhooks.data?.enabled,
    api: keys.data?.enabled,
    calendar: calendar.data?.enabled,
    google: google.data?.enabled,
  };
}
