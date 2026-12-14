/** Dates are shown in the workspace's time zone so everyone reads the same calendar day. */
export const formatDate = (iso: string, timeZone = 'UTC') =>
  new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone }).format(new Date(iso));

export const formatDateTime = (iso: string, timeZone = 'UTC') =>
  new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(
    new Date(iso),
  );

export function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function timezoneOptions(): string[] {
  const zones =
    typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  return zones.includes('UTC') ? zones : ['UTC', ...zones];
}
