import Image from 'next/image';
import { shots, type ShotId } from '@/content/shots';

/** A framed screenshot, or a titled frame until its `src` is set in content/shots.ts. */
export function Shot({
  id,
  className = '',
  eager = false,
}: {
  id: ShotId;
  className?: string;
  /** Load now, for images that start hidden and would otherwise appear blank. */
  eager?: boolean;
}) {
  const { title, file } = shots[id];
  return (
    <figure className={`shot ${className}`}>
      <div aria-hidden className="flex gap-1.5 border-b border-(--line) px-3 py-2.5">
        {[0, 1, 2].map((i) => (
          <i key={i} className="size-2.5 rounded-full bg-(--line)" />
        ))}
      </div>
      <div className="relative aspect-video">
        {file ? (
          // Opposite of the site theme. CSS shows one; the hidden lazy image is not downloaded.
          (['light', 'dark'] as const).map((theme) => (
            <Image
              key={theme}
              src={`/shots/${theme}/${file}.webp`}
              alt={`Workhuddle ${title} screen`}
              fill
              unoptimized
              loading={eager ? 'eager' : 'lazy'}
              className={`shot-${theme} object-cover object-top`}
            />
          ))
        ) : (
          <div className="shot-empty">
            <b className="display text-2xl">{title}</b>
          </div>
        )}
      </div>
    </figure>
  );
}
