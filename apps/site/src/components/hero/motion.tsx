/** Headline words rise one after another. */
export function Words({ text, from = 0 }: { text: string; from?: number }) {
  return text.split(' ').map((word, i) => (
    <span key={word + i}>
      <span className="word">
        <span style={{ animationDelay: `${(from + i) * 70}ms` }}>{word}</span>
      </span>{' '}
    </span>
  ));
}

/** A page headline with its last two words in the accent colour. */
export function Title({ text }: { text: string }) {
  const words = text.split(' ');
  const first = words.slice(0, -2).join(' ');
  return (
    <>
      <Words text={first} from={1} />
      <span className="mark">
        <Words text={words.slice(-2).join(' ')} from={words.length - 1} />
      </span>
    </>
  );
}

/** Background shapes. Each page type arranges the same three differently. */
export function Deco({ kind }: { kind: 'feature' | 'solution' | 'index' }) {
  return (
    <div aria-hidden className={`deco deco-${kind}`}>
      <b data-parallax="140">
        <i />
      </b>
      <b data-parallax="-120">
        <i />
      </b>
      <b data-parallax="180">
        <i />
      </b>
    </div>
  );
}
