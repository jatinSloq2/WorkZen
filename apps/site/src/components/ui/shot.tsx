import Image from 'next/image';
import { shots, type ShotId } from '@/content/shots';

/** A framed screenshot, or a labelled placeholder until its `src` is set in content/shots.ts. */
export function Shot({ id, className = '' }: { id: ShotId; className?: string }) {
  const { title, src } = shots[id];
  return (
    <figure className={`shot ${className}`}>
      <div aria-hidden className="flex gap-1.5 border-b border-(--line) px-3 py-2.5">
        {[0, 1, 2].map((i) => (
          <i key={i} className="size-2.5 rounded-full bg-(--line)" />
        ))}
      </div>
      <div className="relative aspect-[16/10]">
        {src ? (
          <Image
            src={src}
            alt={`Workhuddle ${title} screen`}
            fill
            sizes="(min-width: 1024px) 60vw, 100vw"
            className="object-cover object-top"
          />
        ) : (
          <div className="shot-empty">
            <b className="display text-2xl">{title}</b>
            <span className="text-sm opacity-70">Screenshot coming soon</span>
            <code className="font-mono text-xs opacity-50">shots/{id}.png</code>
          </div>
        )}
      </div>
    </figure>
  );
}
