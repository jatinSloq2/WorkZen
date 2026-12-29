/** Where bars sit, as parts of the whole range. Days are "YYYY-MM-DD", worked out in UTC. */
const DAY = 86_400_000;
const at = (date: string) => Date.parse(`${date}T00:00:00Z`);
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
const monday = (time: number) => time - ((new Date(time).getUTCDay() + 6) % 7) * DAY;

/** More than a year would be unreadable. */
const MAX_WEEKS = 53;

export function range(dates: string[], today: string) {
  const all = dates.map(at);
  const from = monday(Math.min(at(today) - 7 * DAY, ...all));
  const last = Math.max(at(today) + 28 * DAY, ...all);
  const weeks = Math.ceil((last - from + DAY) / (7 * DAY));
  // A very long project starts nearer today.
  const start = weeks > MAX_WEEKS ? Math.max(from, monday(at(today) - 13 * 7 * DAY)) : from;
  const shown = Math.min(MAX_WEEKS, Math.ceil((last - start + DAY) / (7 * DAY)));
  return Array.from({ length: shown }, (_, i) => iso(start + i * 7 * DAY));
}

/** Left and width in percent, or null when it falls wholly outside. */
export function place(weeks: string[], start: string, end: string) {
  const from = at(weeks[0]!);
  const total = weeks.length * 7;
  const first = Math.max(0, (at(start) - from) / DAY);
  const last = Math.min(total, (at(end) - from) / DAY + 1);
  if (last <= first) return null;
  return { left: (first / total) * 100, width: ((last - first) / total) * 100 };
}
