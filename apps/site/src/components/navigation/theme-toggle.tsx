'use client';

export function ThemeToggle() {
  const toggle = () => {
    const root = document.documentElement;
    const next = root.dataset.theme === 'light' ? 'dark' : 'light';
    root.dataset.theme = next;
    try {
      localStorage.setItem('theme', next);
    } catch {
      /* storage blocked: theme lasts for this visit */
    }
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Switch light or dark theme"
      className="grid size-11 place-items-center text-xl"
    >
      <span aria-hidden>◐</span>
    </button>
  );
}
