/** Each "## " starts a section; every other line is a paragraph. */
const doc = (title: string, intro: string, body: string) => ({
  title,
  intro: `${intro} Last updated 24 December 2026.`,
  draft: false,
  sections: body
    .trim()
    .split('## ')
    .filter(Boolean)
    .map((s) => {
      const [h, ...p] = s.trim().split('\n');
      return [h!, p.filter(Boolean).join('\n')] as [string, string];
    }),
});

export const legal = {
  privacy: doc(
    'Privacy policy',
    'What information Workhuddle handles, why we handle it, who can see it, how long it is kept and what control you have.',
    `
## What this policy covers
This policy applies to the Workhuddle website and the Workhuddle app. The website describes the product. The app is where teams create workspaces, plan projects and record their work.
It explains our handling of personal information, which means information that relates to a person who can be identified. A name on a task, a comment you wrote and a record of your leave are all examples.
It does not cover other websites or services you reach through links, or files and tools your organization uses outside Workhuddle.
## Who decides how workspace information is used
Workhuddle is a tool for teams. The organization that runs a workspace chooses who is invited, what is recorded and why. For that content the organization is normally the decision maker, and Workhuddle processes it to provide the service.
If you are a member and want something in a workspace corrected or removed, speak to your workspace owner or administrator first. They can see the context and have the controls. You can still contact us, and we may need to involve them.
For information we need to run our own service, such as your sign-in account and messages you send us, we make those decisions.
## Account information
When you register or accept an invitation we handle your name, email address and password. We use your email address to identify your account, to verify it and to send password reset links.
Your password is not stored as readable text. It is stored as an Argon2 hash, a one-way value used to check what you type at sign-in. Nobody can look it up and tell you what it was, so a forgotten password has to be reset.
If you turn on two-factor authentication, we also keep what is needed to check your codes, with the authenticator secret encrypted, along with your recovery codes and records of any request to reset the second factor.
## Information your team adds
This is most of what Workhuddle holds: projects, milestones, tasks and issues, descriptions, comments, mentions, reactions, attachments, labels and custom fields.
Workspaces can also record information about people, including department and team membership, employee profiles, skills, working capacity, time off, timers, work logs, timesheets, blockers and daily updates.
Edits to some items, such as comments and work logs, can be recorded, so changing an entry does not always remove every trace of the earlier one.
Please record only what your team needs. Avoid putting health details, government identity numbers, payment card numbers or passwords into free text fields. Leave entries should not include medical explanations unless your organization has a lawful reason and has told you.
## Technical and security information
To keep you signed in we keep a session record on our side and a cookie in your browser. Important changes in a workspace are written to an activity log, so teams can see who did what and when.
Servers that deliver a website normally receive technical details with each request, such as a network address and browser type. These can be used to limit abusive traffic and to investigate faults.
## Messages you send us
The contact form on this website saves your name, email, optional company, topic and message in our database. Your network address is held briefly in memory to limit spam. We read it with your address and anything you include, and use it to reply and follow up.
## Why we use information
We use account and workspace information to provide the features you and your team ask for: showing tasks to the right members, calculating progress and workload, producing reports and creating exports.
We use contact details to send messages that the service depends on, including verification, password reset, invitations and security notices. We also send work notifications and digests according to your settings.
We use activity, session and technical information to protect accounts, prevent misuse, diagnose problems and meet legal obligations.
Where the law requires a stated legal basis, these purposes generally rest on providing the service you asked for, our legitimate interest in keeping it secure, your consent where we ask for it, and compliance with legal duties.
## Who can see your information
Other members of your workspace can see content according to their role, permissions and project access. Owners and administrators usually see more than other members, including records about people.
Authorised Workhuddle platform staff may access information when needed to operate, secure or support the service.
Companies that help us run the service, such as hosting and email delivery providers, process information for those tasks.
We may disclose information if a law, court or competent authority requires it, or to protect people and the service from serious harm.
We do not sell personal information. This website currently loads no advertising or analytics scripts.
## Where information is processed
Our providers may process information in a country other than yours, where data protection rules can differ. If your organization has location requirements, ask us before adding personal information to a workspace.
## How long information is kept
We keep information while it is needed for the purpose it was collected for. Several kinds are removed on a set schedule.
A sign-in session lasts up to 30 days. Expired or revoked sessions, used or expired verification and password links, and finished invitations are removed about a week later. The activity log may still show that an invitation happened.
An issue moved to the trash can be recovered for 30 days. After that it is permanently deleted, together with its comments, links, labels and custom field values.
Data export files are kept for 7 days. Import results and report files are also cleared after a short period of about a week.
Other workspace content remains while the workspace needs it. Copies may persist for a limited time in backups, and some records may be retained where law or security requires.
## Your choices and rights
You can change notification preferences in the app and use unsubscribe links in emails that offer them. Essential account and security messages may still be sent.
Depending on where you live, the law may give you rights to know what is held about you, get a copy, correct mistakes, delete information, restrict or object to some uses, withdraw consent and complain to a data protection authority.
To make a request, use the Contact page and tell us which account and workspace it concerns. We may ask you to confirm your identity. If we cannot do all of what you ask, we will explain why.
## Children
Workhuddle is designed for workplaces and is not directed at children. If you believe a child has created an account, contact us so that we can look into it.
## Changes to this policy
We may update this policy when the product or the law changes. The new version and date will appear here. For significant changes we will take reasonable steps to tell account holders.
`,
  ),
  terms: doc(
    'Terms of service',
    'The agreement that applies when you use Workhuddle, explained section by section.',
    `
## Accepting these terms
These terms form an agreement between you and Workhuddle. By creating an account, accepting an invitation or using the service, you agree to them. If you do not agree, please do not use Workhuddle.
If you use Workhuddle for a company or other organization, you confirm that you have authority to act for it, and these terms apply to that organization too.
## What the service is
Workhuddle is an online workspace for organizing projects and tasks, coordinating teams, recording work and reporting progress. It helps you manage work. It does not provide legal, payroll, accounting or employment advice.
Figures such as progress, workload and time totals are calculated from what people enter. Check them before relying on them for pay, billing or decisions about a person.
## Eligibility and accounts
You must be old enough to enter into this agreement where you live. Provide accurate information and keep it current.
Each person should have their own account. Do not share passwords or recovery codes. Turning on two-factor authentication is strongly recommended.
You are responsible for what happens under your account. If you suspect someone else has used it, change your password and tell us promptly.
## Workspaces, owners and administrators
The workspace owner and administrators control membership, roles and permissions. They can give and remove access, and can see information that members add.
They are responsible for using Workhuddle lawfully towards their members. That includes telling people what is recorded, having a proper reason to record it and respecting employment and privacy laws.
Remove people promptly when they no longer need access. Questions about who owns a workspace should be resolved within your organization.
## Your content
You and your organization keep your rights in the content you add. These terms do not transfer ownership to Workhuddle.
You give us a limited permission to host, copy, transmit, back up and display that content as needed to provide, secure and support the service. We do not need it for unrelated purposes.
You confirm that you have the right to add the content and that doing so does not break the law, a contract or someone else’s rights.
## Acceptable use
Do not use Workhuddle for unlawful activity, to harass or discriminate, to carry out covert or excessive monitoring of people, or to store content you have no right to hold.
Do not upload malicious software, attempt to reach other workspaces or accounts, get around permissions or limits, overload the service or collect data from it by scraping.
Security testing needs permission. See the Security page for how to report a problem responsibly.
## Plans, payment and cancellation
Workhuddle has a free plan and paid plans with member and project limits. Current prices and limits are shown on the pricing page and in the app.
Paid plans are bought in advance through Razorpay, monthly, quarterly or yearly. Upgrading credits the value of unused days. Moving to a smaller plan or a shorter cycle is not possible until the paid period ends. They do not renew or charge you automatically. When the period ends, the workspace returns to the free plan limits and its content is kept.
For questions about taxes, invoices or refunds, contact us before paying.
## Availability and changes to the service
We work to keep Workhuddle available and reliable, but maintenance, faults and events outside our control can interrupt it. We do not promise uninterrupted or error-free operation.
We may add, change or remove features. Where a change significantly reduces what you can do, we will take reasonable steps to give notice.
## Your responsibility for copies
Use the export tools to keep your own copy of information you cannot afford to lose, especially before deleting content, removing a workspace or ending your use. Items permanently deleted may not be recoverable.
## Suspension and ending the agreement
You may stop using Workhuddle at any time and may ask us to delete your account. Deleting a personal account does not necessarily remove work your organization still needs.
We may limit or suspend access if these terms are seriously or repeatedly broken, if there is a security risk or if the law requires it. Where it is reasonable and safe, we will explain why and give you a chance to respond.
## Disclaimers and limitation of liability
To the extent the law allows, Workhuddle is provided as it is and as available, without implied warranties such as fitness for a particular purpose.
To the extent the law allows, we are not liable for indirect or consequential losses, or for loss of profit, business or goodwill.
Nothing in these terms removes consumer rights or liability that cannot lawfully be limited.
## Changes, disputes and contact
We may update these terms and will publish the new version with its date. Continuing to use Workhuddle after it takes effect means you accept it.
If you have a concern, please contact us first so that we can try to resolve it. This does not remove your right to go to a court or authority that has jurisdiction.
`,
  ),
  cookies: doc(
    'Cookie policy',
    'What Workhuddle stores in your browser, what each item does and how to control it.',
    `
## What cookies and local storage are
A cookie is a small piece of text that a website asks your browser to keep and send back with later requests. It lets a service recognise a signed-in browser.
Local storage is another space in your browser. A page can read what it saved there, but it is not automatically sent with every request.
## The sign-in cookie
When you sign in to the app, it sets a session cookie, named wp_session by default. It lets you move between screens without entering your password each time.
Scripts running on a page cannot read this cookie, and it is restricted on requests that come from other websites. It lasts up to 30 days, and the session can be ended sooner.
This cookie is strictly necessary. Without it the app cannot keep you signed in.
## Your theme preference
This website saves whether you chose the light or dark theme in local storage, under a simple setting named theme. It contains no name or account details and stays until you clear it.
## Analytics and advertising
This website currently loads no analytics or advertising scripts, so it sets no cookies to measure visits or follow you across sites. If that changes, we will update this page first and ask for consent where the law requires it.
## Controlling storage
Your browser settings let you view, delete and block cookies and site data. You can also use a private window, which normally discards them when closed.
Clearing data signs you out and returns the theme to its default. On a shared computer, sign out when you finish.
`,
  ),
  security: doc(
    'Security',
    'The safeguards built into Workhuddle, what you should do yourself and how to report a weakness.',
    `
## A shared responsibility
No online service can promise perfect security. We build safeguards into Workhuddle, and each workspace controls who is let in and what is stored. Both matter.
## Password protection
Passwords are stored as Argon2 hashes. Argon2 is designed to make guessing passwords from stored values slow and costly. A strong, unique password still matters, because a reused one can be stolen elsewhere.
## Two-factor authentication
You can add a code from an authenticator app to your sign-in, so a stolen password alone is not enough. Keep your recovery codes somewhere safe and separate from your phone.
Resetting a lost second factor includes a waiting period, which gives the real owner time to notice an unwanted request.
## Sign-in sessions
The session cookie cannot be read by page scripts. Sessions expire and can be revoked. Sign out on any device you do not control.
## Permissions and activity history
Roles and permissions limit what each member can do. Give people the access their job needs and no more. The activity log helps you check important changes.
## Abuse protection
The service uses rate limiting to slow repeated requests, such as password guessing, and sends security headers that help browsers block common attacks.
## Checklist for workspace owners
Ask members to turn on two-factor authentication. Review the member list and pending invitations regularly. Remove leavers the same day. Keep secrets such as passwords and keys out of tasks and comments.
## Reporting a vulnerability
Use the Contact page. Describe where the problem is, the steps to reproduce it and what could happen. Do not include real passwords or other people’s information.
Test only with accounts and workspaces you own. Do not access, change or delete other people’s data, disrupt the service or publish details before we have had a reasonable chance to fix the problem.
## If something goes wrong
If you think your account is compromised, change your password, review two-factor settings and contact your workspace owner and us. Where the law requires us to notify people or authorities about an incident, we will.
`,
  ),
};
