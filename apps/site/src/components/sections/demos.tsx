'use client';

import { useState, type ReactNode } from 'react';

const Chip = ({
  on,
  onClick,
  children,
}: {
  on?: boolean;
  onClick: () => void;
  children: ReactNode;
}) => (
  <button
    type="button"
    aria-pressed={on}
    onClick={onClick}
    className={`min-h-11 cursor-pointer rounded-lg border px-4 text-left font-semibold ${on ? 'border-(--primary) bg-(--primary) text-(--on-primary)' : 'border-(--line)'}`}
  >
    {children}
  </button>
);
const Meter = ({ value }: { value: number }) => (
  <span className="block h-3 rounded bg-(--line)">
    <span
      className="block h-full rounded bg-(--primary) transition-[width]"
      style={{ width: `${Math.min(value, 100)}%` }}
    />
  </span>
);
const toggle = <T,>(list: T[], x: T) =>
  list.includes(x) ? list.filter((y) => y !== x) : [...list, x];

function Milestones() {
  const [done, set] = useState([0]);
  return (
    <>
      <Meter value={done.length * 25} />
      <div className="grid gap-2 sm:grid-cols-4">
        {['Scope', 'Design', 'Build', 'Launch'].map((m, i) => (
          <Chip key={m} on={done.includes(i)} onClick={() => set(toggle(done, i))}>
            {m}
          </Chip>
        ))}
      </div>
    </>
  );
}
function Tasks() {
  const [name, setName] = useState('');
  const [who, setWho] = useState('Asha');
  const [list, set] = useState(['Write release notes · Asha']);
  return (
    <>
      <input
        aria-label="Task name"
        placeholder="Type a task"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="min-h-11 rounded-lg border border-(--line) bg-(--background) px-3"
      />
      <div className="flex flex-wrap gap-2">
        {['Asha', 'Ravi', 'Meera'].map((p) => (
          <Chip key={p} on={who === p} onClick={() => setWho(p)}>
            {p}
          </Chip>
        ))}
        <Chip
          onClick={() => {
            if (name.trim()) {
              set([`${name.trim()} · ${who}`, ...list]);
              setName('');
            }
          }}
        >
          Add task
        </Chip>
      </div>
      <ul>
        {list.map((t, i) => (
          <li key={i} className="border-t border-(--line) py-2">
            {t}
          </li>
        ))}
      </ul>
    </>
  );
}
function Thread() {
  const [text, setText] = useState('');
  const [list, set] = useState(['Can we use the shorter headline?']);
  const [likes, setLikes] = useState(0);
  return (
    <>
      {list.map((t, i) => (
        <p key={i} className="rounded-lg border border-(--line) p-3">
          {t}
        </p>
      ))}
      <div className="flex flex-wrap gap-2">
        <Chip onClick={() => setLikes(likes + 1)}>👍 {likes}</Chip>
        <input
          aria-label="Reply"
          placeholder="Write a reply"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-(--line) bg-(--background) px-3"
        />
        <Chip
          onClick={() => {
            if (text.trim()) {
              set([...list, text.trim()]);
              setText('');
            }
          }}
        >
          Send
        </Chip>
      </div>
    </>
  );
}
function Flow() {
  const [at, set] = useState(0);
  const steps = ['To do', 'In progress', 'Review', 'Done'];
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-4">
        {steps.map((s, i) => (
          <p
            key={s}
            className={`rounded-lg border p-4 transition-colors ${i === at ? 'border-(--primary) bg-(--primary) text-(--on-primary)' : 'border-(--line)'}`}
          >
            {s}
          </p>
        ))}
      </div>
      <div className="flex gap-2">
        <Chip onClick={() => set(Math.min(at + 1, 3))}>
          {at === 2 ? 'Approve' : 'Move forward'}
        </Chip>
        <Chip onClick={() => set(at === 3 ? 0 : Math.max(at - 1, 0))}>
          {at === 3 ? 'Start again' : 'Send back'}
        </Chip>
      </div>
    </>
  );
}
function Capacity() {
  const [load, set] = useState([40, 110, 60]);
  return (
    <>
      {['Asha', 'Ravi', 'Meera'].map((p, i) => (
        <label key={p} className="block">
          <span className="flex justify-between">
            <b>{p}</b>
            <span>
              {load[i]}%{load[i]! > 100 ? ' · over capacity' : ''}
            </span>
          </span>
          <input
            type="range"
            max={140}
            step={10}
            value={load[i]}
            onChange={(e) => set(load.map((n, j) => (j === i ? Number(e.target.value) : n)))}
            className="w-full accent-(--primary)"
          />
        </label>
      ))}
    </>
  );
}
function Blockers() {
  const [clear, set] = useState<string[]>([]);
  const all = ['Waiting on copy approval', 'Need server access', 'Design question open'];
  return (
    <>
      <p role="status">{all.length - clear.length} blockers open</p>
      {all.map((b) => (
        <Chip key={b} on={clear.includes(b)} onClick={() => set(toggle(clear, b))}>
          {clear.includes(b) ? '✓ Cleared: ' : 'Clear: '}
          {b}
        </Chip>
      ))}
    </>
  );
}
function Chart() {
  const [key, set] = useState<'Completed' | 'Opened'>('Completed');
  const data = { Completed: [3, 5, 4, 8], Opened: [6, 4, 7, 5] };
  return (
    <>
      <div className="flex gap-2">
        {(['Completed', 'Opened'] as const).map((k) => (
          <Chip key={k} on={key === k} onClick={() => set(k)}>
            {k}
          </Chip>
        ))}
      </div>
      <div className="flex h-48 items-end gap-3">
        {data[key].map((n, i) => (
          <div key={i} className="flex h-full flex-1 flex-col justify-end text-center">
            <b>{n}</b>
            <span
              className="rounded-t bg-(--primary) transition-[height] duration-500"
              style={{ height: `${n * 10}%` }}
            />
            <span className="text-sm">Week {i + 1}</span>
          </div>
        ))}
      </div>
    </>
  );
}
function Triage() {
  const [type, set] = useState('All');
  const items = [
    ['Bug', 'Invite link fails'],
    ['Request', 'Add a calendar view'],
    ['Bug', 'Date shows wrong'],
    ['Operations', 'Renew domain'],
  ];
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {['All', 'Bug', 'Request', 'Operations'].map((t) => (
          <Chip key={t} on={type === t} onClick={() => set(t)}>
            {t}
          </Chip>
        ))}
      </div>
      <ul>
        {items
          .filter(([t]) => type === 'All' || t === type)
          .map(([t, n]) => (
            <li key={n} className="rise flex justify-between border-t border-(--line) py-3">
              <span>{n}</span>
              <span className="opacity-70">{t}</span>
            </li>
          ))}
      </ul>
    </>
  );
}

const demos: Record<string, () => ReactNode> = {
  'project-management': Milestones,
  'task-management': Tasks,
  'team-collaboration': Thread,
  'workflow-management': Flow,
  'team-workload': Capacity,
  accountability: Blockers,
  analytics: Chart,
  'issue-tracking': Triage,
};

export function Demo({ id }: { id: string }) {
  const View = demos[id]!;
  return (
    <section aria-label="Try it" className="grid gap-4">
      <h2 className="display text-2xl">Try it yourself</h2>
      <View />
    </section>
  );
}
