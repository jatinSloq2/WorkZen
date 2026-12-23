type Doc = { title: string; intro: string; draft?: boolean; sections: [string, string][] };
const d = (title: string, intro: string, sections: [string, string][], draft = false): Doc => ({ title, intro, sections, draft });

export const docs = {
  guides: d('Guides', 'Short, practical advice for running team work.', [
    ['Give every task one owner', 'Others can help, but one person should answer for the outcome. Name that person when the task is created.'],
    ['Write what done means', 'Add one or two checks a reviewer can verify, such as the link works on mobile.'],
    ['Raise blockers early', 'Record what is stuck, who can unblock it and when you will check again.'],
    ['Limit work in progress', 'Finish open tasks before starting more. Fewer active items usually means faster delivery.'],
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
    ['What is Workzen?', 'A workspace to organize projects, coordinate teams and keep responsibilities clear.'],
    ['Who is it for?', 'Teams that need to see who owns what.'],
    ['Is the website preview real data?', 'No. It uses made-up demo data.'],
    ['How much does it cost?', 'Pricing has not been published yet.'],
  ]),
  changelog: d('Changelog', 'Product updates.', [['No releases published yet', 'Updates will be listed here with their dates.']]),
  blog: d('Blog', 'Writing on planning and teamwork.', [['No posts yet', 'Until then, the Guides page has practical advice.']]),
  status: d('Status', 'Service availability.', [['No live status feed yet', 'This page does not monitor the service. Contact us if something is not working.']]),
  security: d('Security', 'How to reach us about security.', [
    ['Details not published', 'A description of security practices will be added after review.'],
    ['Report a problem', 'Use the Contact page. Do not include passwords or other secrets.'],
  ]),
  accessibility: d('Accessibility', 'We want this website to work for everyone.', [
    ['What we build for', 'Keyboard access, visible focus, a skip link, labelled controls and reduced-motion support.'],
    ['Testing', 'No formal accessibility audit has been done yet.'],
    ['Feedback', 'Tell us about any barrier through the Contact page.'],
  ]),
  privacy: d('Privacy policy', 'How this marketing website handles information.', [
    ['Contact messages', 'The contact form opens your email app. The website does not store the message. Emails you send are received by us.'],
    ['Browser storage', 'Your light or dark theme choice is saved in your browser.'],
    ['Product app', 'Account and workspace data in the app needs its own policy, to be added before launch.'],
  ], true),
  terms: d('Terms of service', 'Terms for using Workzen.', [['Being prepared', 'Terms covering accounts, acceptable use, payments, cancellation and liability will be published before launch.']], true),
  cookies: d('Cookie policy', 'What this website stores on your device.', [
    ['Theme preference', 'Saved in local storage so the site keeps your light or dark choice.'],
    ['Analytics and advertising', 'This website currently includes no analytics or advertising scripts.'],
  ], true),
} satisfies Record<string, Doc>;

export type DocId = keyof typeof docs;
