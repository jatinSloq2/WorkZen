import Link from 'next/link';

export function Logo() {
  return (
    <Link
      href="/"
      className="inline-flex items-center gap-2.5 text-lg font-extrabold tracking-tight"
    >
      <svg viewBox="0 0 20 16" aria-hidden className="h-4 w-5" fill="currentColor">
        <path d="M0 0h4v16H0zM16 0h4v16h-4zM4 12h4v4H4zM12 12h4v4h-4z" />
        <path d="M8 4h4v12H8z" fill="var(--primary)" />
      </svg>
      Workhuddle
    </Link>
  );
}
