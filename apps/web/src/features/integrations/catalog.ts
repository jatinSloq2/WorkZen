import { CalendarDays, GitBranch, KeyRound, Mail, MessageSquare, UserRound, Webhook } from 'lucide-react';

/** Every integration and how it is used. Each one works differently, so each has its own page. */
export const APPS = [
  {
    id: 'github',
    name: 'GitHub',
    icon: GitBranch,
    summary: 'Branches and pull requests on your issues.',
    steps: [
      'Turn GitHub on, then connect it and choose your repositories.',
      'Open a project, go to Members, and link a repository.',
      'Put an issue key such as WEB-12 in a branch name or pull request title.',
    ],
  },
  {
    id: 'webhooks',
    name: 'Webhooks',
    icon: Webhook,
    summary: 'Send events to Zapier, Make, n8n or your own app.',
    steps: [
      'Turn webhooks on and add an https address.',
      'Copy the signing secret. It is shown once.',
      'Send a test event and check it under Deliveries.',
    ],
  },
  {
    id: 'api',
    name: 'API keys',
    icon: KeyRound,
    summary: 'Read and change issues from your own scripts.',
    steps: [
      'Turn the API on.',
      'Create a key with only the access the script needs.',
      'Send it in the Authorization header. Never put it in a web address.',
    ],
  },
  {
    id: 'calendar',
    name: 'Calendar feeds',
    icon: CalendarDays,
    summary: 'Due dates, time off and holidays in your calendar app.',
    steps: [
      'Turn feeds on for the workspace.',
      'Each person gets their own private link.',
      'Add the link in Google Calendar, Outlook or Apple Calendar.',
    ],
  },
  {
    id: 'google',
    name: 'Google sign-in',
    icon: UserRound,
    summary: 'Sign in with a Google account.',
    steps: [
      'Your server administrator adds the Google credentials once.',
      'People then choose “Sign in with Google”.',
      'An existing account is linked only after its owner confirms by email.',
    ],
  },
  { id: 'slack', name: 'Slack', icon: MessageSquare, summary: 'Post updates to a channel.', soon: true },
  { id: 'email', name: 'Email-in', icon: Mail, summary: 'Turn an email into an issue.', soon: true },
] as const;

export type AppId = (typeof APPS)[number]['id'];
