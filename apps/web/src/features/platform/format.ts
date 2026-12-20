import { PLATFORM_REASON_MAX, PLATFORM_REASON_MIN } from '@work/shared';

/** "1.5 MB". Binary units, one decimal at most. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`;
}

/** The same rule as the API: 10 to 300 characters once trimmed. Returns a message, or undefined when fine. */
export function reasonProblem(reason: string): string | undefined {
  const length = reason.trim().length;
  if (length < PLATFORM_REASON_MIN) return `Write at least ${PLATFORM_REASON_MIN} characters.`;
  if (length > PLATFORM_REASON_MAX) return `Keep it under ${PLATFORM_REASON_MAX} characters.`;
  return undefined;
}

/** "5 minutes", "3 hours", "2 days". */
export function formatAge(seconds: number | null): string {
  if (seconds === null) return 'never';
  if (seconds < 90) return `${Math.max(0, Math.round(seconds))} seconds`;
  const minutes = seconds / 60;
  if (minutes < 90) return `${Math.round(minutes)} minutes`;
  const hours = minutes / 60;
  if (hours < 48) return `${Math.round(hours)} hours`;
  return `${Math.round(hours / 24)} days`;
}
