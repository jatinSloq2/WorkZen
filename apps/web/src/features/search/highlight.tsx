import type { TextPart } from '@work/shared';

/**
 * Text with its matching words marked. Built from parts, as React text nodes, never from HTML, so
 * whatever the text contains is shown as text and cannot run.
 */
export function Highlighted({ parts }: { parts: TextPart[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.match ? (
          <mark key={i} className="rounded bg-primary/30 px-0.5 font-semibold text-foreground">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}
