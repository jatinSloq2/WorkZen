'use client';

import { useState, type KeyboardEvent } from 'react';

type Task = { name: string; who: string; done: boolean; blocked?: boolean };
const t = (name: string, who: string, done = false, blocked = false): Task => ({
  name,
  who,
  done,
  blocked,
});
const seed: Record<string, Task[]> = {
  'Website launch': [
    t('Write release notes', 'Asha'),
    t('Fix invite email link', 'Ravi', false, true),
    t('Approve page layouts', 'Meera', true),
    t('Set up domain', 'Kabir', true),
  ],
  'Mobile app': [
    t('Design sign-in screen', 'Meera', true),
    t('Push notification setup', 'Ravi'),
    t('Offline task list', 'Ravi'),
    t('Test on older phones', 'Asha'),
  ],
  'Spring campaign': [
    t('Draft launch email', 'Kabir', true),
    t('Book design review', 'Asha', true),
    t('Publish case study', 'Meera', true),
    t('Schedule posts', 'Kabir', false, true),
  ],
};
const views = ['Overview', 'Projects', 'Teams', 'Activity log'] as const;
const percent = (list: Task[]) =>
  Math.round((list.filter((x) => x.done).length / list.length) * 100);

function Bar({ value, label }: { value: number; label: string }) {
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
      className="block h-2 rounded bg-(--line)"
    >
      <span
        className="block h-full rounded bg-(--primary) transition-[width]"
        style={{ width: `${value}%` }}
      />
    </span>
  );
}

export function Dashboard() {
  const [view, setView] = useState<(typeof views)[number]>('Overview');
  const [data, setData] = useState(seed);
  const [project, setProject] = useState('Website launch');
  const [log, setLog] = useState(['Website launch opened']);
  const tasks = data[project]!;
  const people = ['Asha', 'Ravi', 'Meera', 'Kabir'].map(
    (who) =>
      [
        who,
        Object.values(data)
          .flat()
          .filter((x) => x.who === who && !x.done).length,
      ] as const,
  );

  const toggle = (name: string) => {
    const done = !tasks.find((x) => x.name === name)!.done;
    setData({
      ...data,
      [project]: tasks.map((x) => (x.name === name ? { ...x, done, blocked: false } : x)),
    });
    setLog([`${name} ${done ? 'completed' : 'reopened'} in ${project}`, ...log].slice(0, 6));
  };
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = ['ArrowDown', 'ArrowRight'].includes(e.key)
      ? 1
      : ['ArrowUp', 'ArrowLeft'].includes(e.key)
        ? -1
        : 0;
    if (!step) return;
    e.preventDefault();
    const i = (views.indexOf(view) + step + views.length) % views.length;
    setView(views[i]!);
    (e.currentTarget.children[i] as HTMLElement).focus();
  };

  return (
    <figure
      aria-label="Interactive Workzen preview"
      className="grid gap-3 text-sm lg:grid-cols-[11rem_1fr]"
    >
      <div
        role="tablist"
        aria-label="Preview views"
        onKeyDown={keys}
        className="panel flex flex-wrap content-start gap-1 p-2! lg:flex-col lg:flex-nowrap"
        data-float
      >
        {views.map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            id={`tab-${v[0]}`}
            aria-controls="preview-panel"
            aria-selected={view === v}
            tabIndex={view === v ? 0 : -1}
            onClick={() => setView(v)}
            className={`min-h-11 shrink-0 rounded px-3 text-left ${view === v ? 'bg-(--primary) font-bold text-(--on-primary)' : 'hover:bg-(--line)/40'}`}
          >
            {v}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id="preview-panel"
        aria-labelledby={`tab-${view[0]}`}
        className="panel min-h-[22rem] shadow-(--shadow-neo)"
        data-float
      >
        {view === 'Overview' && (
          <>
            <div className="flex flex-wrap gap-2">
              {Object.keys(data).map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={project === name}
                  onClick={() => setProject(name)}
                  className={`min-h-10 rounded border-2 px-3 font-semibold ${project === name ? 'border-(--primary-text)' : 'border-(--line)'}`}
                >
                  {name}
                </button>
              ))}
            </div>
            <p className="mt-4 mb-1 flex justify-between font-bold">
              <span>Project progress</span>
              <span className="tabular-nums">{percent(tasks)}%</span>
            </p>
            <Bar value={percent(tasks)} label="Project progress" />
            <ul className="mt-3">
              {tasks.map((x) => (
                <li key={x.name} className="border-t border-(--line)">
                  <label className="flex min-h-14 cursor-pointer items-center gap-3">
                    <input
                      type="checkbox"
                      checked={x.done}
                      onChange={() => toggle(x.name)}
                      className="size-4 accent-(--primary)"
                    />
                    <span className={`flex-1 ${x.done ? 'line-through opacity-60' : ''}`}>
                      {x.name}
                      <span className="block text-xs opacity-70">{x.who}</span>
                    </span>
                    {x.blocked && (
                      <span className="rounded border border-(--accent) px-2 text-xs text-(--accent)">
                        Blocked
                      </span>
                    )}
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
        {view === 'Projects' &&
          Object.entries(data).map(([name, list]) => (
            <button
              key={name}
              type="button"
              onClick={() => {
                setProject(name);
                setView('Overview');
              }}
              className="mb-3 block w-full rounded border border-(--line) p-4 text-left hover:border-(--primary-text)"
            >
              <span className="mb-2 flex justify-between font-bold">
                <span>{name}</span>
                <span>{percent(list)}%</span>
              </span>
              <Bar value={percent(list)} label={`${name} progress`} />
            </button>
          ))}
        {view === 'Teams' && (
          <>
            <p className="mb-3 font-bold">Open tasks by person</p>
            {people.map(([who, n]) => (
              <p key={who} className="flex items-center gap-3 border-t border-(--line) py-4">
                <span className="w-14">{who}</span>
                <span className="flex-1">
                  <Bar value={n * 25} label={`${who} open tasks`} />
                </span>
                <span className="tabular-nums">{n}</span>
              </p>
            ))}
          </>
        )}
        {view === 'Activity log' && (
          <ul>
            {log.map((x, i) => (
              <li key={i} className="border-b border-(--line) py-3">
                {x}
              </li>
            ))}
          </ul>
        )}
      </div>
      <figcaption className="text-xs opacity-70 lg:col-span-2">
        Tick a task and the progress, team and activity views update.
      </figcaption>
    </figure>
  );
}
