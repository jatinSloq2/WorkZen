'use client';

import { Download } from 'lucide-react';
import { useId, useState } from 'react';
import { toast } from 'sonner';
import { REPORT_MIN_GROUP, type Rate, type Stat } from '@work/shared';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { saveBlob } from '@/features/security/download';
import { ApiError } from '@/lib/api-client';

/** A figure, or the reason it is not shown. The count is always there. */
export function statText(s: Stat, unit: string, pick: 'mean' | 'median' | 'p85' = 'median'): string {
  if (s.count === 0) return 'No data';
  if (s.suppressed || s[pick] === null) return `Not shown (${s.count} ${s.count === 1 ? 'issue' : 'issues'})`;
  return `${s[pick]} ${unit}`;
}

export function rateText(r: Rate): string {
  if (r.whole === 0) return 'No data';
  if (r.suppressed || r.percent === null) return `Not shown (${r.whole} ${r.whole === 1 ? 'issue' : 'issues'})`;
  return `${r.percent}%`;
}

/**
 * One measure: the figure, then in plain words what it means and what it does not. The second
 * line is not decoration: a number without its limits is how reports get misread.
 */
export function Measure({
  title, value, detail, means, doesNot,
}: { title: string; value: React.ReactNode; detail?: React.ReactNode; means: string; doesNot: string }) {
  const id = useId();
  return (
    <Card className="space-y-2 p-4" aria-labelledby={id}>
      <h3 id={id} className="text-[13px] font-semibold text-muted-foreground">{title}</h3>
      <p className="text-2xl font-bold tabular-nums">{value}</p>
      {detail && <p className="text-[13px] text-muted-foreground">{detail}</p>}
      <p className="text-xs text-subtle"><span className="font-semibold">Means:</span> {means}</p>
      <p className="text-xs text-subtle"><span className="font-semibold">Does not mean:</span> {doesNot}</p>
    </Card>
  );
}

export function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-bold">{title}</h2>
        {note && <p className="max-w-prose text-[13px] text-muted-foreground">{note}</p>}
      </div>
      {children}
    </section>
  );
}

export function SmallGroupNote() {
  return (
    <p className="text-xs text-subtle">
      A figure over fewer than {REPORT_MIN_GROUP} issues or people shows its count only, so a number
      cannot point at one person.
    </p>
  );
}

export function ReportError({ error }: { error: unknown }) {
  const message = error instanceof ApiError ? error.message : 'The report could not be loaded. Try again.';
  return <Alert variant="error" role="alert">{message}</Alert>;
}

/** Downloads the report the screen shows, with the same dates, grouping and filter. */
export function CsvButton({ href }: { href: string }) {
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      const res = await fetch(href, { credentials: 'same-origin' }).catch(() => {
        throw new ApiError(0, 'NETWORK', 'Can’t reach the server. Check your connection and try again.');
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new ApiError(res.status, undefined, res.status === 429 ? 'You have exported a lot in the last hour. Try again later.' : (json?.message ?? 'The export failed. Try again.'));
      }
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'report.csv';
      saveBlob(await res.blob(), name);
      toast.success('Report downloaded');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The export failed. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button type="button" variant="secondary" onClick={run} loading={busy}>
      <Download className="size-4" aria-hidden /> Download CSV
    </Button>
  );
}
