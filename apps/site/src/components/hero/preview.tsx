'use client';

import { useState } from 'react';

const nav = ['Overview', 'My issues', 'Projects', 'Teams', 'Workload', 'Blockers', 'Daily updates', 'Reports'] as const;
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
type Task = (typeof seed)[number];

function Bar({ label, value, note }: { label: string; value: number; note: string }) {
  return (
    <div className="mb-4">
      <p className="flex justify-between gap-3"><span>{label}</span><span className="tabular-nums opacity-70">{note}</span></p>
      <span className="mt-1 block h-2 rounded bg-(--line)"><span className="block h-full rounded bg-(--primary) transition-[width] duration-300" style={{ width: `${value}%` }} /></span>
    </div>
  );
}

export function Preview() {
  const [view, setView] = useState<(typeof nav)[number]>('Overview');
  const [tasks, setTasks] = useState(seed);
  const [log, setLog] = useState<string[]>([]);
  const done = tasks.filter((t) => t.at === 2).length;
  const percent = Math.round((done / tasks.length) * 100);
  const open = people.map((who) => [who, tasks.filter((t) => t.who === who && t.at < 2).length] as const);
  const blocked = tasks.filter((t) => t.blocked);

  const move = (task: Task) => {
    const at = (task.at + 1) % 3;
    setTasks(tasks.map((t) => (t.name === task.name ? { ...t, at, blocked: false } : t)));
    setLog([`${task.who} moved “${task.name}” to ${columns[at]}`, ...log].slice(0, 5));
  };
  const card = (t: Task) => (
    <button key={t.name} type="button" onClick={() => move(t)} aria-label={`${t.name}, ${columns[t.at]}. Move to ${columns[(t.at + 1) % 3]}`}
      className={`mb-2 block w-full cursor-pointer rounded-lg border bg-(--background) p-3 text-left font-medium hover:border-(--primary-text) ${t.blocked ? 'border-(--accent)' : 'border-(--line)'}`}>
      {t.name}
      <span className="mt-3 flex justify-between gap-2 text-xs opacity-70"><span>{t.who}</span><span>{t.blocked ? 'Blocked' : columns[t.at]}</span></span>
    </button>
  );
  const waiting = blocked.length ? blocked.map(card) : <p className="opacity-70">Nothing is blocked.</p>;

  return (
    <figure aria-label="Interactive Workzen workspace preview" className="stage">
      <div className="grid text-left text-sm md:grid-cols-[11rem_1fr] xl:grid-cols-[12rem_1fr_17rem]">
        <nav aria-label="Preview views" className="flex flex-wrap content-start gap-1 border-b border-(--line) p-3 md:flex-col md:flex-nowrap md:border-r md:border-b-0">
          <p className="display hidden px-3 pb-3 text-lg md:block">Workzen</p>
          {nav.map((n) => <button key={n} type="button" aria-pressed={view === n} onClick={() => setView(n)} className={`min-h-10 cursor-pointer rounded px-3 text-left ${view === n ? 'bg-(--primary) font-bold text-(--on-primary)' : 'hover:bg-(--line)/40'}`}>{n}</button>)}
        </nav>
        <div className="min-h-[24rem] p-4 sm:p-6">
          <p className="display text-2xl">{view === 'Overview' ? 'Website launch' : view}</p>
          <p className="mb-5 opacity-70" aria-live="polite">{done} of {tasks.length} tasks done</p>
          {view === 'Overview' && (
            <>
              <Bar label="Progress" value={percent} note={`${percent}%`} />
              <div className="grid gap-3 sm:grid-cols-3">
                {columns.map((c, i) => <div key={c}><p className="mb-2 font-bold">{c}</p>{tasks.filter((t) => t.at === i).map(card)}</div>)}
              </div>
            </>
          )}
          {view === 'My issues' && tasks.filter((t) => t.who === 'Asha').map(card)}
          {view === 'Projects' && [['Website launch', percent], ['Mobile app', 25], ['Spring campaign', 75]].map(([n, v]) => <Bar key={n} label={String(n)} value={Number(v)} note={`${v}%`} />)}
          {view === 'Teams' && [['Product', 'Asha, Meera'], ['Engineering', 'Ravi'], ['Marketing', 'Kabir']].map(([team, who]) => <p key={team} className="flex justify-between border-t border-(--line) py-4"><b>{team}</b><span>{who}</span></p>)}
          {view === 'Workload' && open.map(([who, n]) => <Bar key={who} label={who} value={n * 33} note={`${n} open`} />)}
          {view === 'Blockers' && waiting}
          {view === 'Daily updates' && (log.length ? log.map((l, i) => <p key={i} className="border-t border-(--line) py-3">{l}</p>) : <p className="opacity-70">Move a task and the update appears here.</p>)}
          {view === 'Reports' && <><Bar label="Completed" value={percent} note={`${done}`} /><Bar label="Open" value={100 - percent} note={`${tasks.length - done}`} /><Bar label="Blocked" value={(blocked.length / tasks.length) * 100} note={`${blocked.length}`} /></>}
        </div>
        <div className="border-t border-(--line) p-5 md:col-span-2 xl:col-span-1 xl:border-t-0 xl:border-l">
          <p className="mb-3 font-bold">Workload</p>
          {open.map(([who, n]) => <Bar key={who} label={who} value={n * 33} note={`${n} open`} />)}
          <p className="mb-2 font-bold">Blockers</p>
          {waiting}
        </div>
      </div>
      <figcaption className="border-t border-(--line) px-4 py-2 text-xs opacity-70">Click a task to move it to the next stage.</figcaption>
    </figure>
  );
}
