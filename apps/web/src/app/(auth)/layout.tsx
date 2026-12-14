import { Logo, LogoMark } from '@/components/logo';
import { APP_TAGLINE } from '@/lib/config';

const sample = [
  {
    title: 'Quarterly client report',
    owner: 'Maya',
    status: 'In review',
    note: 'Reviewer Dev, due Friday',
  },
  {
    title: 'Vendor contract renewal',
    owner: 'Jun',
    status: 'Blocked',
    note: 'Waiting on legal sign-off',
  },
  {
    title: 'Onboarding checklist update',
    owner: 'Sana',
    status: 'In progress',
    note: '6 of 8 hours estimated',
  },
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* The brand panel is always dark, whichever theme the form side uses. */}
      <aside
        data-theme="dark"
        className="relative hidden flex-col justify-between overflow-hidden bg-background p-12 text-foreground lg:flex"
      >
        <Logo />
        <div className="max-w-md space-y-8">
          <h2 className="text-4xl font-extrabold leading-[1.1] tracking-tight">{APP_TAGLINE}</h2>
          <p className="text-sm text-muted-foreground">
            Every piece of work has an owner, a state and a history. No productivity scores, no
            surveillance.
          </p>
          {/* Layered panels give the depth. The data is sample data and hidden from assistive tech. */}
          <div aria-hidden className="relative pb-6 pr-6 pt-2">
            <div className="rounded-panel border-2 border-border-strong bg-surface shadow-neo">
              {sample.map((row, i) => (
                <div
                  key={row.title}
                  className={`flex items-center gap-3 p-3.5 ${i > 0 ? 'border-t border-divider' : ''}`}
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-full border border-border-strong bg-elevated text-xs font-semibold">
                    {row.owner[0]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold">{row.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {row.owner} · {row.note}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-button border px-2 py-0.5 text-[11px] font-semibold ${
                      row.status === 'Blocked'
                        ? 'border-danger/50 bg-danger/10 text-danger'
                        : row.status === 'In review'
                          ? 'border-accent/60 bg-accent/15 text-foreground'
                          : 'border-primary/60 bg-primary/15 text-link'
                    }`}
                  >
                    {row.status}
                  </span>
                </div>
              ))}
            </div>
            <div className="absolute -bottom-1 right-0 w-44 rounded-card border border-border-strong bg-elevated p-3 shadow-neo-sm">
              <p className="text-xs text-muted-foreground">Workload this week</p>
              <p className="text-2xl font-bold tabular-nums">84%</p>
              <p className="text-xs text-warning">Near capacity</p>
            </div>
          </div>
          <p aria-hidden className="text-xs text-subtle">
            Sample data
          </p>
        </div>
        <LogoMark className="absolute -right-6 -top-6 text-[12rem] text-hover" accent={false} />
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
