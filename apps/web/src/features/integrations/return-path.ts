import { organizationsApi } from '@/features/organizations/api';

/** Where to send someone back after GitHub or Slack: that integration's own page. */
export async function integrationPath(orgId: string, app: string): Promise<string> {
  try {
    const found = (await organizationsApi.list()).find((o) => o.id === orgId);
    return found ? `/w/${found.slug}/integrations/apps/${app}` : '/';
  } catch {
    // Connecting worked; only the way back is unknown.
    return '/';
  }
}
