/** The keyboard shortcuts, in one list that both the handlers' documentation and the help dialog use. */

export type Shortcut = { keys: string[]; label: string };
export type ShortcutGroup = { title: string; shortcuts: Shortcut[] };

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Anywhere',
    shortcuts: [
      { keys: ['Ctrl/⌘', 'K'], label: 'Open the command palette' },
      { keys: ['C'], label: 'Create an issue' },
      { keys: ['/'], label: 'Focus the search box' },
      { keys: ['?'], label: 'Show this list' },
      { keys: ['Esc'], label: 'Close a dialog or clear the selection' },
    ],
  },
  {
    title: 'Board and issue cards',
    shortcuts: [
      { keys: ['↑', '↓', '←', '→'], label: 'Move between cards' },
      { keys: ['Enter'], label: 'Open the issue' },
      { keys: ['S'], label: 'Change status (opens the palette for this issue)' },
      { keys: ['A'], label: 'Assign the issue to yourself' },
      { keys: ['Alt', '←'], label: 'Move the card to the previous status' },
      { keys: ['Alt', '→'], label: 'Move the card to the next status' },
      { keys: ['X'], label: 'Select or unselect the card for bulk actions' },
    ],
  },
  {
    title: 'In the command palette',
    shortcuts: [
      { keys: ['↑', '↓'], label: 'Choose a result' },
      { keys: ['Enter'], label: 'Run it' },
    ],
  },
];

/** True when the key press belongs to a text field, so a shortcut must not fire. */
export function isTypingTarget(el: EventTarget | null) {
  if (!(el instanceof HTMLElement)) return false;
  return (
    el.isContentEditable ||
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT' ||
    el.getAttribute('role') === 'combobox' ||
    el.getAttribute('role') === 'checkbox' ||
    el.getAttribute('role') === 'radio' ||
    el.getAttribute('role') === 'textbox'
  );
}

/** A shortcut with Ctrl, Cmd or Alt held belongs to the browser or to a specific handler. */
export const hasModifier = (e: KeyboardEvent) => e.ctrlKey || e.metaKey || e.altKey;
