'use client';

import { ChevronRight } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useId } from 'react';

/*
 * Phase 11B: small SVG charts. The repo has no chart library, so these are drawn by hand. Every
 * chart is a picture of a table that sits under it in a collapsible, so the same figures can be read
 * with a keyboard or a screen reader. The picture itself is described by one sentence.
 */

export type ChartSeries = { name: string; values: (number | null)[]; tone: 'primary' | 'info' | 'success' | 'warning' };

const FILL: Record<ChartSeries['tone'], string> = {
  primary: 'fill-primary',
  info: 'fill-info',
  success: 'fill-success',
  warning: 'fill-warning',
};
const STROKE: Record<ChartSeries['tone'], string> = {
  primary: 'stroke-primary',
  info: 'stroke-info',
  success: 'stroke-success',
  warning: 'stroke-warning',
};

const W = 640;
const H = 220;
const PAD = { l: 44, r: 12, t: 12, b: 28 };

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

const fmt = (n: number | null, unit = '') => (n === null ? '—' : `${Math.round(n * 100) / 100}${unit}`);

function Legend({ series }: { series: ChartSeries[] }) {
  if (series.length < 2) return null;
  return (
    <ul className="flex flex-wrap gap-4 text-xs text-muted-foreground">
      {series.map((s) => (
        <li key={s.name} className="flex items-center gap-1.5">
          <svg width="10" height="10" aria-hidden>
            <rect width="10" height="10" rx="2" className={FILL[s.tone]} />
          </svg>
          {s.name}
        </li>
      ))}
    </ul>
  );
}

function DataTable({ labels, series, unit, caption }: { labels: string[]; series: ChartSeries[]; unit?: string; caption: string }) {
  return (
    <Collapsible className="text-[13px]">
      <CollapsibleTrigger className="group flex items-center gap-1 text-muted-foreground hover:text-foreground">
        <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" aria-hidden />
        Show the figures as a table
      </CollapsibleTrigger>
      <CollapsibleContent>
      <div className="mt-2">
        <Table className="w-full min-w-0">
          <TableCaption className="sr-only">{caption}</TableCaption>
          <TableHeader>
            <TableRow className="border-b border-divider">
              <TableHead scope="col" className="py-1 pl-0 pr-4 font-semibold">Period</TableHead>
              {series.map((s) => (
                <TableHead key={s.name} scope="col" className="py-1 pl-0 pr-4 text-right font-semibold">{s.name}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {labels.map((l, i) => (
              <TableRow key={l} className="border-b border-divider/60">
                <TableHead scope="row" className="py-1 pl-0 pr-4 font-normal">{l}</TableHead>
                {series.map((s) => (
                  <TableCell key={s.name} className="py-1 pl-0 pr-4 text-right tabular-nums">{fmt(s.values[i] ?? null, unit)}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </CollapsibleContent>
      </Collapsible>
  );
}

function Frame({
  title, summary, labels, series, unit, children, max,
}: {
  title: string; summary: string; labels: string[]; series: ChartSeries[]; unit?: string; max: number;
  children: (x: (i: number) => number, y: (v: number) => number, plotW: number) => React.ReactNode;
}) {
  const id = useId();
  const plotW = W - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (labels.length <= 1 ? plotW / 2 : (i + 0.5) * (plotW / labels.length));
  const y = (v: number) => PAD.t + plotH - (v / max) * plotH;
  const ticks = [0, 0.5, 1].map((t) => t * max);
  const every = Math.max(1, Math.ceil(labels.length / 8));
  return (
    <figure className="space-y-2" aria-labelledby={id}>
      <figcaption id={id} className="text-[13px] font-semibold">{title}</figcaption>
      <Legend series={series} />
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}. ${summary}`} className="h-auto w-full max-w-3xl">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="stroke-divider" strokeWidth="1" />
            <text x={PAD.l - 6} y={y(t) + 4} textAnchor="end" className="fill-muted-foreground text-[10px]">{fmt(t, unit)}</text>
          </g>
        ))}
        {labels.map((l, i) =>
          i % every === 0 ? (
            <text key={l} x={x(i)} y={H - 8} textAnchor="middle" className="fill-muted-foreground text-[10px]">
              {l.replace('Week of ', '')}
            </text>
          ) : null,
        )}
        {children(x, y, plotW)}
      </svg>
      <DataTable labels={labels} series={series} unit={unit} caption={`${title}, as a table`} />
    </figure>
  );
}

const maxOf = (series: ChartSeries[]) => niceMax(Math.max(0, ...series.flatMap((s) => s.values.map((v) => v ?? 0))));

export function BarChart({ title, summary, labels, series, unit }: { title: string; summary: string; labels: string[]; series: ChartSeries[]; unit?: string }) {
  const max = maxOf(series);
  return (
    <Frame title={title} summary={summary} labels={labels} series={series} unit={unit} max={max}>
      {(x, y, plotW) => {
        const group = plotW / Math.max(1, labels.length);
        const bar = Math.max(2, Math.min(28, (group * 0.7) / series.length));
        return labels.flatMap((l, i) =>
          series.map((s, k) => {
            const v = s.values[i] ?? 0;
            const left = x(i) - (bar * series.length) / 2 + k * bar;
            return <rect key={`${l}-${s.name}`} x={left} y={y(v)} width={bar - 1} height={Math.max(0, y(0) - y(v))} rx="2" className={FILL[s.tone]} />;
          }),
        );
      }}
    </Frame>
  );
}

export function LineChart({ title, summary, labels, series, unit }: { title: string; summary: string; labels: string[]; series: ChartSeries[]; unit?: string }) {
  const max = maxOf(series);
  return (
    <Frame title={title} summary={summary} labels={labels} series={series} unit={unit} max={max}>
      {(x, y) =>
        series.map((s) => {
          const pts = s.values.map((v, i) => (v === null ? null : ([x(i), y(v)] as const)));
          const path = pts.filter(Boolean).map((p) => `${p![0]},${p![1]}`).join(' ');
          return (
            <g key={s.name}>
              <polyline points={path} fill="none" strokeWidth="2" className={STROKE[s.tone]} />
              {pts.map((p, i) => (p ? <circle key={i} cx={p[0]} cy={p[1]} r="3" className={FILL[s.tone]} /> : null))}
            </g>
          );
        })
      }
    </Frame>
  );
}
