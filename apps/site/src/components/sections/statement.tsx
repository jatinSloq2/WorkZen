const rows = [
  ['Projects', 'Issues', 'Boards', 'Workflows', 'Blockers', 'Daily updates', 'Workload', 'Reports'],
  [
    'Timesheet',
    'Time off',
    'Templates',
    'Recurring work',
    'Custom fields',
    'CSV import',
    'Search',
    'Inbox',
  ],
];
const line =
  'A task with no owner is a wish. Workhuddle gives every piece of work a name, a date and a place where its progress can be seen.';

/** Two rows of feature names that slide in opposite directions as you scroll. */
export function Ribbon({ items }: { items?: string[] }) {
  const shown = items ? [items, [...items].reverse()] : rows;
  return (
    <div aria-hidden className="space-y-3 overflow-hidden pt-20">
      {shown.map((row, r) => (
        <div
          key={r}
          data-marquee={r ? 1 : -1}
          className="display flex w-max gap-3 text-2xl md:text-4xl"
        >
          {[...row, ...row].map((x, i) => (
            <span
              key={i}
              className={`rounded-full border-2 px-6 py-2 whitespace-nowrap ${(i + r) % 3 ? 'border-(--line)' : 'border-(--primary) text-(--primary-text)'}`}
            >
              {x}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

export function Statement({ text = line }: { text?: string }) {
  return (
    <section className="wrap pt-(--space-section)">
      <p
        data-scrub-words
        className="display max-w-5xl text-[clamp(2rem,4.6vw,4.25rem)] leading-[1.08]"
      >
        {text.split(' ').map((word, i) => (
          <span key={i}>
            <span data-word>{word}</span>{' '}
          </span>
        ))}
      </p>
    </section>
  );
}
