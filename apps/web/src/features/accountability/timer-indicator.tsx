'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { Timer } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { workspacePath } from '@/features/navigation/nav';
import { timerApi, timerKey } from './api';
import { messageOf, useAccountabilityRefresh } from './hooks';

function elapsed(startedAt: string, now: number): string {
  const total = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

/** Small indicator in the top bar. Shows nothing unless a timer is running or needs a look. */
/** The top bar sits outside the workspace context, so it passes the workspace in. */
export function TimerIndicator({ organization }: { organization: { id: string; slug: string } }) {
  const refresh = useAccountabilityRefresh(organization.id);
  const q = useQuery({
    queryKey: timerKey(organization.id),
    queryFn: () => timerApi.state(organization.id),
    refetchInterval: 60_000,
  });
  const [now, setNow] = useState(() => Date.now());
  const running = q.data?.timer ?? null;
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [running]);

  const stop = useMutation({
    mutationFn: () => timerApi.stop(organization.id, {}),
    onSuccess: () => {
      toast.success('Timer stopped and time logged');
      void refresh.time();
    },
    onError: (err) => toast.error(messageOf(err, 'Could not stop the timer')),
  });
  const discard = useMutation({
    mutationFn: () => timerApi.discard(organization.id),
    onSuccess: () => {
      toast.success('Timer discarded');
      void refresh.time();
    },
    onError: (err) => toast.error(messageOf(err, 'Could not discard the timer')),
  });

  if (!q.data || (!running && q.data.needsReviewCount === 0)) return null;
  const flagged = q.data.needsReviewCount;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          aria-label={running ? `Timer running on ${running.issue.key}` : 'Time entries need a check'}
        >
          <Timer className="size-4" aria-hidden />
          <span className="tabular-nums">
            {running ? `${running.issue.key} · ${elapsed(running.startedAt, now)}` : `${flagged} to check`}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="space-y-3">
        {running && (
          <div className="space-y-2">
            <p className="font-semibold">Timer running</p>
            <p className="text-[13px]">
              <Link
                className="font-mono font-semibold underline-offset-2 hover:underline"
                href={workspacePath(organization.slug, `/issues/${running.issue.key}`)}
              >
                {running.issue.key}
              </Link>{' '}
              {running.issue.title}
            </p>
            <p className="text-xs text-subtle">
              It stops by itself after {q.data.autoStopHours} hours, and the entry is marked to check.
            </p>
            <div className="flex gap-2">
              <Button size="sm" loading={stop.isPending} onClick={() => stop.mutate()}>
                Stop and log
              </Button>
              <Button size="sm" variant="destructive-ghost" loading={discard.isPending} onClick={() => discard.mutate()}>
                Discard
              </Button>
            </div>
          </div>
        )}
        {flagged > 0 && (
          <p className="text-[13px] text-muted-foreground">
            {flagged === 1 ? '1 time entry was' : `${flagged} time entries were`} stopped
            automatically.{' '}
            <Link className="font-semibold underline" href={workspacePath(organization.slug, '/timesheet')}>
              Check them in your timesheet
            </Link>
            .
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
