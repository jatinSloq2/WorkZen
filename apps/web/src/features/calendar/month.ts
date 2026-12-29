import type { CalendarData } from './api';

/** Plain "YYYY-MM-DD" days, worked out in UTC so no time zone can move them. */
const DAY = 86_400_000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);

/** "2027-01" moved by a number of months. */
export function addMonths(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  return iso(Date.UTC(y!, m! - 1 + by, 1)).slice(0, 7);
}

/** Whole weeks, Monday first, that cover the month. */
export function monthDays(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const first = Date.UTC(y!, m! - 1, 1);
  const last = Date.UTC(y!, m!, 0);
  const start = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY;
  const end = last + ((7 - new Date(last).getUTCDay()) % 7) * DAY;
  return Array.from({ length: Math.round((end - start) / DAY) + 1 }, (_, i) => iso(start + i * DAY));
}

export const monthTitle = (month: string) =>
  new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00Z`),
  );

export const dayTitle = (date: string) =>
  new Intl.DateTimeFormat('en', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));

export type Entry =
  | { kind: 'holiday'; id: string; label: string }
  | { kind: 'leave'; id: string; label: string }
  | { kind: 'issue'; id: string; label: string; issueKey: string; done: boolean };

/** What falls on each of the given days: holidays first, then people away, then work due. */
export function byDay(days: string[], data: CalendarData): Map<string, Entry[]> {
  const map = new Map<string, Entry[]>(days.map((d) => [d, []]));
  for (const h of data.holidays) {
    map.get(h.date)?.push({ kind: 'holiday', id: h.id, label: h.name });
  }
  for (const day of days) {
    for (const l of data.timeOff) {
      if (l.start <= day && day <= l.end) {
        map.get(day)!.push({ kind: 'leave', id: l.id, label: l.label });
      }
    }
  }
  for (const i of data.issues) {
    map.get(i.date)?.push({
      kind: 'issue',
      id: i.id,
      label: `${i.key} ${i.title}`,
      issueKey: i.key,
      done: i.done,
    });
  }
  return map;
}
