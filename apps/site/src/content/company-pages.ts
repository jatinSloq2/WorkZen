type Chapter = { title: string; text: string; rows: string[] };
const c = (title: string, text: string, ...rows: string[]): Chapter => ({ title, text, rows });

export const aboutStory = [
  c(
    'Work starts scattered',
    'A request arrives in chat, the plan sits in a spreadsheet and the real status lives in someone’s head. Each place is reasonable on its own. Together they make a simple question, such as “is this on track?”, surprisingly hard to answer.',
    'Chat message',
    'Old spreadsheet',
    'Memory',
  ),
  c(
    'It gets a home',
    'In Workhuddle the request becomes an issue inside a project. It carries its description, files and discussion, so the next person does not have to ask for the background.',
    'Issue created',
    'Files attached',
    'Project chosen',
  ),
  c(
    'Someone owns it',
    'One person is named. Others can help, but everyone knows who to ask and who will say when it is finished.',
    'Owner named',
    'Date agreed',
    'Priority set',
  ),
  c(
    'Progress shows itself',
    'As the work moves through its stages, progress, workload and blockers update from what people actually did. Nobody has to assemble a status report by hand.',
    'In progress',
    'Blocker cleared',
    'Done',
  ),
];

export const aboutShifts: [string, string][] = [
  ['“Who has this?”', 'The name is on the task.'],
  ['“Where did we decide that?”', 'The reason sits beside the work.'],
  ['“Are we late?”', 'Progress comes from the tasks.'],
  ['“Why is Ravi overwhelmed?”', 'Workload is visible before it hurts.'],
];

export const beliefs: [string, string][] = [
  [
    'One owner',
    'Shared responsibility often means nobody follows up. A named owner is a kindness to everyone waiting.',
  ],
  [
    'Visible, not watched',
    'Show the state of work so people can help each other, not so they feel observed.',
  ],
  ['Honest claims', 'We describe what exists today and say plainly what does not.'],
  ['Plain screens', 'A new teammate should understand a page without a training session.'],
  ['Room to differ', 'Teams name their own stages and fields, because no two work the same way.'],
];

export const hiring = [
  c(
    'Say hello',
    'Send the form with a link to your work or profile and a few lines on what you would like to build. No long cover letter is needed.',
    'Your profile link',
    'A short note',
  ),
  c(
    'A first conversation',
    'If there is a match, we would talk about what you have done, what you want next and what the work really involves. It goes both ways.',
    'Your questions',
    'Our questions',
  ),
  c(
    'Show how you work',
    'We prefer a small, relevant exercise or a walk through something you made over puzzle questions. It should respect your time.',
    'Real problem',
    'Your reasoning',
  ),
  c(
    'A clear answer',
    'We aim to tell you where you stand and, when the answer is no, to say so plainly.',
    'Decision',
    'Next step',
  ),
];

export const habits: [string, string][] = [
  ['Write it down', 'Decisions and reasons go where the next person can find them.'],
  ['Own the outcome', 'Take a piece of work from start to finish and say when you need help.'],
  ['Raise it early', 'A problem mentioned today is cheaper than one discovered next week.'],
  ['Keep it simple', 'Choose the solution the next person can understand.'],
  ['Care about the user', 'Every screen is used by someone with a job to finish.'],
];

export const areas: [string, string, string][] = [
  [
    'Areas',
    'Engineering',
    'Web, API, permissions, data and performance. Good work here is reliable and easy to change.',
  ],
  [
    'Areas',
    'Design',
    'Flows, interface and accessibility. Good work here makes the next step obvious.',
  ],
  ['Areas', 'Product', 'Understanding problems and deciding what not to build.'],
  [
    'Areas',
    'Support',
    'Helping teams set up, and bringing what they struggle with back to the product.',
  ],
  [
    'Applying',
    'Are you hiring now?',
    'Open roles are listed on this page. If none are shown, you can still send an open application.',
  ],
  ['Applying', 'Will I get a reply?', 'We cannot promise a reply to every open application.'],
  [
    'Applying',
    'What should I include?',
    'A link to your profile or work, and what you would like to build.',
  ],
  ['Applying', 'Can I ask for my details to be removed?', 'Yes. Ask through the contact page.'],
];
