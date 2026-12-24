import { legal } from './legal';
type Doc = { title: string; intro: string; draft?: boolean; sections: [string, string][] };
const d = (title: string, intro: string, sections: [string, string][], draft = false): Doc => ({
  title,
  intro,
  sections,
  draft,
});

export const docs = {
  guides: d('Guides', 'Short, practical advice for running team work.', [
    [
      'Give every task one owner',
      'Others can help, but one person should answer for the outcome. Name that person when the task is created.',
    ],
    [
      'Write what done means',
      'Add one or two checks a reviewer can verify, such as the link works on mobile.',
    ],
    [
      'Raise blockers early',
      'Record what is stuck, who can unblock it and when you will check again.',
    ],
    [
      'Limit work in progress',
      'Finish open tasks before starting more. Fewer active items usually means faster delivery.',
    ],
  ]),
  templates: d('Templates', 'Outlines you can copy into your own workflow.', [
    ['Task brief', 'Goal, owner, due date, definition of done, dependencies.'],
    ['Weekly review', 'Finished, slipped and why, blocked, priorities for next week.'],
    ['Bug report', 'What happened, what was expected, steps to reproduce, device, severity.'],
    ['Project kickoff', 'Problem, outcome, scope, out of scope, milestones, owner.'],
  ]),
  help: d('Help center', 'Common starting points.', [
    ['Create an account', 'Use Get started to register in the app.'],
    ['Sign in', 'Use Sign in in the top bar.'],
    ['Still stuck?', 'Send us a message from the Contact page.'],
  ]),
  faq: d('FAQ', 'Answers to common questions.', [
    [
      'What is Workzen?',
      'A workspace to organize projects, coordinate teams and keep responsibilities clear.',
    ],
    ['Who is it for?', 'Teams that need to see who owns what.'],
    ['How much does it cost?', 'Pricing has not been published yet.'],
  ]),
  changelog: d('Changelog', 'Product updates.', [
    ['No releases published yet', 'Updates will be listed here with their dates.'],
  ]),
  blog: d('Blog', 'Writing on planning and teamwork.', [
    ['No posts yet', 'Until then, the Guides page has practical advice.'],
  ]),
  status: d('Status', 'Service availability.', [
    [
      'No live status feed yet',
      'This page does not monitor the service. Contact us if something is not working.',
    ],
  ]),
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
