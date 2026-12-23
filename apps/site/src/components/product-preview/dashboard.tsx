const tasks = [
  ['Write release notes', 'Asha', 'In progress'],
  ['Fix invite email link', 'Ravi', 'Blocked'],
  ['Review onboarding copy', 'Meera', 'In review'],
  ['Plan sprint 14', 'Kabir', 'To do'],
];
const load: [string, number][] = [['Asha', 6], ['Ravi', 9], ['Meera', 4], ['Kabir', 5]];

export function Dashboard() {
  return (
    <figure aria-label="Workzen dashboard preview with demo data" className="grid gap-3 text-sm lg:grid-cols-[10rem_1fr_16rem]">
      <ul aria-hidden className="panel hidden space-y-3 lg:block" data-float>
        {['Overview', 'Projects', 'Teams', 'Activity log'].map((x, i) => <li key={x} className={i ? 'opacity-60' : 'font-bold text-(--primary)'}>{x}</li>)}
      </ul>
      <div className="panel shadow-(--shadow-neo)" data-float>
        <p className="mb-2 font-bold">Website launch</p>
        <ul>
          {tasks.map(([name, who, state]) => (
            <li key={name} className="flex items-center justify-between gap-2 border-t border-(--line) py-3">
              <span>{name}<span className="block text-xs opacity-60">{who}</span></span>
              <span className={`shrink-0 rounded border px-2 py-0.5 text-xs ${state === 'Blocked' ? 'border-(--accent) text-(--accent)' : 'border-(--line)'}`}>{state}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="grid content-start gap-3 sm:grid-cols-2 lg:grid-cols-1">
        <div className="panel" data-float>
          <p className="font-bold">Project progress</p>
          <p className="my-1 text-3xl font-extrabold tabular-nums">68%</p>
          <div role="progressbar" aria-label="Project progress" aria-valuenow={68} aria-valuemin={0} aria-valuemax={100} className="h-2 rounded bg-(--line)"><div className="h-full w-[68%] rounded bg-(--primary)" /></div>
        </div>
        <div className="panel" data-float>
          <p className="mb-2 font-bold">Open tasks by person</p>
          {load.map(([who, n]) => (
            <p key={who} className="flex items-center gap-2 py-0.5 text-xs">
              <span className="w-10">{who}</span>
              <span className="h-2 flex-1"><span className={`block h-full ${n > 7 ? 'bg-(--accent)' : 'bg-(--primary)'}`} style={{ width: `${n * 10}%` }} /></span>
              <span className="tabular-nums">{n}</span>
            </p>
          ))}
        </div>
      </div>
      <figcaption className="text-xs opacity-60 lg:col-span-3">Illustrative preview with demo data.</figcaption>
    </figure>
  );
}
