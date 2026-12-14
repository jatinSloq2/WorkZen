import { Logo } from '@/components/logo';

const sample = [
  {
    title: 'Quarterly client report',
    owner: 'M',
    ownerName: 'Maya',
    status: 'In review',
    note: 'Reviewer Dev, due Friday',
  },
  {
    title: 'Vendor contract renewal',
    owner: 'J',
    ownerName: 'Jun',
    status: 'Blocked',
    note: 'Waiting on legal sign-off',
  },
  {
    title: 'Onboarding checklist update',
    owner: 'S',
    ownerName: 'Sana',
    status: 'In progress',
    note: '6 of 8 hours estimated',
  },
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="hidden flex-col justify-between bg-panel p-12 text-panel-foreground lg:flex">
        <Logo className="text-panel-foreground" />
        <div className="max-w-md space-y-8">
          <h2 className="text-3xl font-semibold leading-tight tracking-tight">
            Every piece of work has an owner, a state and a history.
          </h2>
          <div
            aria-hidden
            className="divide-y divide-white/10 rounded-lg border border-white/10 bg-white/[0.04]"
          >
            {sample.map((row) => (
              <div key={row.title} className="flex items-center gap-3 p-3.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/10 text-sm font-medium">
                  {row.owner}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{row.title}</p>
                  <p className="truncate text-xs text-panel-muted">{row.note}</p>
                </div>
                <span className="shrink-0 text-xs text-panel-muted">{row.status}</span>
              </div>
            ))}
          </div>
          <p aria-hidden className="text-xs text-panel-muted">
            Sample data
          </p>
        </div>
        <p className="text-sm text-panel-muted">
          Ownership over activity. Accountability without surveillance.
        </p>
      </aside>
      <main className="flex flex-col px-6 py-8 sm:px-12">
        <Logo className="lg:hidden" />
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          {children}
        </div>
      </main>
    </div>
  );
}
