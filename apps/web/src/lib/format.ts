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

/** A calendar date such as "2026-12-14". It has no time zone, so it is shown as that same day everywhere. */
export const formatDateOnly = (date: string) =>
  new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );

/** "40" or "37.5": no trailing zeros. */
export const formatHours = (hours: number) =>
  new Intl.NumberFormat('en', { maximumFractionDigits: 2 }).format(hours);
