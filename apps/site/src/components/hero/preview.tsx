'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const nav = [
  'Overview',
  'My issues',
  'Projects',
  'Teams',
  'Workload',
  'Blockers',
  'Daily updates',
  'Reports',
] as const;
const columns = ['To do', 'In progress', 'Done'];
const people = ['Asha', 'Ravi', 'Meera', 'Kabir'];
const seed = [
  { name: 'Write release notes', who: 'Asha', at: 0, blocked: false },
  { name: 'Set up offline list', who: 'Ravi', at: 0, blocked: false },
  { name: 'Fix invite email link', who: 'Ravi', at: 1, blocked: true },
  { name: 'Draft launch email', who: 'Kabir', at: 1, blocked: false },
  { name: 'Approve page layouts', who: 'Meera', at: 2, blocked: false },
  { name: 'Set up domain', who: 'Kabir', at: 2, blocked: false },
];
export type View = (typeof nav)[number];
type Task = (typeof seed)[number];
// The demo plays these moves in order, then starts again.
const script = [
  'Draft launch email',
  'Write release notes',
  'Fix invite email link',
  'Set up offline list',
  'Write release notes',
  'Set up offline list',
];

function Bar({ label, value, note }: { label: string; value: number; note: string }) {
  return (
    <div className="mb-4">
      <p className="flex justify-between gap-3">
        <span>{label}</span>
        <span className="tabular-nums opacity-70">{note}</span>
      </p>
      <span className="mt-1 block h-2 rounded bg-(--line)">
        <span
          className="block h-full rounded bg-(--primary) transition-[width] duration-300"
          style={{ width: `${value}%` }}
        />
      </span>
    </div>
  );
}

export function Preview({
  start = 'Overview',
  autoplay = true,
}: {
  start?: View;
  autoplay?: boolean;
}) {
  const [view, setView] = useState<View>(start);
  const [tasks, setTasks] = useState(seed);
  const [log, setLog] = useState<string[]>(
    start === 'Daily updates'
      ? [
          'Ravi is working on the invite email link',
          'Kabir is drafting the launch email',
          'Meera approved the page layouts',
        ]
      : [],
  );
  const [playing, setPlaying] = useState(false);
  const step = useRef(0);
  const root = useRef<HTMLElement>(null);
  const spots = useRef(new Map<string, DOMRect>());
  const visible = useRef(true);

  useEffect(() => {
    setPlaying(autoplay && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const watch = new IntersectionObserver(
      ([entry]) => {
        visible.current = entry!.isIntersecting;
      },
      { threshold: 0.25 },
    );
    watch.observe(root.current!);
    return () => watch.disconnect();
  }, [autoplay]);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      if (!visible.current || document.hidden) return;
      const name = script[step.current];
      if (!name) {
        step.current = 0;
        setTasks(seed);
        setLog([]);
        return;
      }
      step.current += 1;
      const task = tasks.find((t) => t.name === name);
      if (task && task.at < 2) move(task);
    }, 1700);
    return () => clearInterval(timer);
  });

  // Cards slide from where they were to where they are now.
  useLayoutEffect(() => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.current!.querySelectorAll<HTMLElement>('[data-card]').forEach((el) => {
      const key = el.dataset.card!;
      const now = el.getBoundingClientRect();
      const was = spots.current.get(key);
      // Positions are viewport based, so compare relative to the preview itself.
      const base = root.current!.getBoundingClientRect();
      const rel = new DOMRect(now.x - base.x, now.y - base.y, now.width, now.height);
      spots.current.set(key, rel);
      if (!was || still) return;
      const dx = was.x - rel.x,
        dy = was.y - rel.y;
      if (Math.abs(dx) + Math.abs(dy) > 2)
        el.animate(
          [
            {
              transform: `translate(${dx}px, ${dy}px) rotate(3deg)`,
              boxShadow: '0 12px 30px #0008',
            },
            { transform: 'none' },
          ],
          { duration: 600, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' },
        );
    });
  }, [tasks, view]);

  const done = tasks.filter((t) => t.at === 2).length;
  const percent = Math.round((done / tasks.length) * 100);
  const open = people.map(
    (who) => [who, tasks.filter((t) => t.who === who && t.at < 2).length] as const,
  );
  const blocked = tasks.filter((t) => t.blocked);

  const move = (task: Task) => {
    const at = (task.at + 1) % 3;
    setTasks(tasks.map((t) => (t.name === task.name ? { ...t, at, blocked: false } : t)));
    setLog([`${task.who} moved “${task.name}” to ${columns[at]}`, ...log].slice(0, 5));
  };
  const card = (t: Task, place = 'board') => (
    <button
      key={t.name}
      data-card={`${place}-${t.name}`}
      type="button"
      onClick={() => {
        setPlaying(false);
        move(t);
      }}
      aria-label={`${t.name}, ${columns[t.at]}. Move to ${columns[(t.at + 1) % 3]}`}
      className={`mb-2 block w-full cursor-pointer rounded-lg border bg-(--background) p-3 text-left font-medium hover:border-(--primary-text) ${t.blocked ? 'border-(--accent)' : 'border-(--line)'}`}
    >
      {t.name}
      <span className="mt-3 flex justify-between gap-2 text-xs opacity-70">
        <span>{t.who}</span>
        <span>{t.blocked ? 'Blocked' : columns[t.at]}</span>
      </span>
    </button>
  );
  const waiting = blocked.length ? (
    blocked.map((t) => card(t, 'blocked'))
  ) : (
    <p className="opacity-70">Nothing is blocked.</p>
  );

  return (
    <figure
      ref={root}
      aria-label="Interactive Workhuddle workspace preview"
      className="stage"
      data-paused={!playing || undefined}
    >
      <div className="grid text-left text-sm md:grid-cols-[11rem_1fr] xl:grid-cols-[12rem_1fr_17rem]">
        <nav
          aria-label="Preview views"
          className="flex flex-wrap content-start gap-1 border-b border-(--line) p-3 md:flex-col md:flex-nowrap md:border-r md:border-b-0"
        >
          <p className="display hidden px-3 pb-3 text-lg md:block">Workhuddle</p>
          {nav.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={view === n}
              onClick={() => {
                setPlaying(false);
                setView(n);
              }}
              className={`min-h-10 cursor-pointer rounded px-3 text-left ${view === n ? 'bg-(--primary) font-bold text-(--on-primary)' : 'hover:bg-(--line)/40'}`}
            >
              {n}
            </button>
          ))}
        </nav>
        <div className="min-h-[24rem] p-4 sm:p-6">
          <p className="display text-2xl">{view === 'Overview' ? 'Website launch' : view}</p>
          <p className="mb-5 opacity-70" aria-live={playing ? 'off' : 'polite'}>
            {done} of {tasks.length} tasks done
          </p>
          {view === 'Overview' && (
            <>
              <Bar label="Progress" value={percent} note={`${percent}%`} />
              <div className="grid gap-3 sm:grid-cols-3">
                {columns.map((c, i) => (
                  <div key={c}>
                    <p className="mb-2 font-bold">{c}</p>
                    {tasks.filter((t) => t.at === i).map((t) => card(t))}
                  </div>
                ))}
              </div>
            </>
          )}
          {view === 'My issues' && tasks.filter((t) => t.who === 'Asha').map((t) => card(t))}
          {view === 'Projects' &&
            [
              ['Website launch', percent],
              ['Mobile app', 25],
              ['Spring campaign', 75],
            ].map(([n, v]) => <Bar key={n} label={String(n)} value={Number(v)} note={`${v}%`} />)}
          {view === 'Teams' &&
            [
              ['Product', 'Asha, Meera'],
              ['Engineering', 'Ravi'],
              ['Marketing', 'Kabir'],
            ].map(([team, who]) => (
              <p key={team} className="flex justify-between border-t border-(--line) py-4">
                <b>{team}</b>
                <span>{who}</span>
              </p>
            ))}
          {view === 'Workload' &&
            open.map(([who, n]) => <Bar key={who} label={who} value={n * 33} note={`${n} open`} />)}
          {view === 'Blockers' && waiting}
          {view === 'Daily updates' &&
            (log.length ? (
              log.map((l, i) => (
                <p key={i} className="border-t border-(--line) py-3">
                  {l}
                </p>
              ))
            ) : (
              <p className="opacity-70">Move a task and the update appears here.</p>
            ))}
          {view === 'Reports' && (
            <>
              <Bar label="Completed" value={percent} note={`${done}`} />
              <Bar label="Open" value={100 - percent} note={`${tasks.length - done}`} />
              <Bar
                label="Blocked"
                value={(blocked.length / tasks.length) * 100}
                note={`${blocked.length}`}
              />
            </>
          )}
        </div>
        <div className="border-t border-(--line) p-5 md:col-span-2 xl:col-span-1 xl:border-t-0 xl:border-l">
          <p className="mb-3 font-bold">Workload</p>
          {open.map(([who, n]) => (
            <Bar key={who} label={who} value={n * 33} note={`${n} open`} />
          ))}
          <p className="mb-2 font-bold">Blockers</p>
          {waiting}
        </div>
      </div>
      <figcaption className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-t border-(--line) px-4 py-2 text-xs">
        <span className="opacity-70">Click a task to move it to the next stage.</span>
        {log[0] && (
          <span key={log[0] + log.length} className="rise font-semibold text-(--primary-text)">
            {log[0]}
          </span>
        )}
        <button
          type="button"
          className="min-h-8 cursor-pointer rounded border border-(--line) px-3"
          onClick={() => setPlaying(!playing)}
        >
          {playing ? 'Pause demo' : 'Play demo'}
        </button>
      </figcaption>
    </figure>
  );
}
