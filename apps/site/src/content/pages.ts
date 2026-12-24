import { library } from './library';
import { legal } from './legal';
type Doc = { title: string; intro: string; draft?: boolean; sections: [string, string][] };
const d = (title: string, intro: string, sections: [string, string][], draft = false): Doc => ({
  title,
  intro,
  sections,
  draft,
});

export const docs = {
  ...library,
  accessibility: d('Accessibility', 'We want this website to work for everyone.', [
    [
      'What we build for',
      'Keyboard access, visible focus, a skip link, labelled controls and reduced-motion support.',
    ],
    ['Testing', 'No formal accessibility audit has been done yet.'],
    ['Feedback', 'Tell us about any barrier through the Contact page.'],
  ]),
  ...legal,
} satisfies Record<string, Doc>;

export type DocId = keyof typeof docs;
