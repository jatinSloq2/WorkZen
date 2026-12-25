/** Contact details come from environment settings. Empty ones are not shown. */
type Channel = {
  label: string;
  value: string | undefined;
  href: string;
  note: string;
  placeholder?: boolean;
};

const mail = (label: string, value: string | undefined, note: string): Channel => ({
  label,
  value,
  href: `mailto:${value}`,
  note,
});
const link = (label: string, value: string | undefined, note: string): Channel => ({
  label,
  value,
  href: value ?? '',
  note,
});
const phone = process.env.NEXT_PUBLIC_PHONE;
const whatsapp = process.env.NEXT_PUBLIC_WHATSAPP;
const address = process.env.NEXT_PUBLIC_ADDRESS;

const configured: Channel[] = [
  mail('General', process.env.NEXT_PUBLIC_CONTACT_EMAIL, 'Anything else'),
  mail('Sales', process.env.NEXT_PUBLIC_SALES_EMAIL, 'Plans and rollout'),
  mail('Support', process.env.NEXT_PUBLIC_SUPPORT_EMAIL, 'Help with your workspace'),
  mail('Security', process.env.NEXT_PUBLIC_SECURITY_EMAIL, 'Report a weakness'),
  mail('Careers', process.env.NEXT_PUBLIC_CAREERS_EMAIL, 'Work with us'),
  { label: 'Phone', value: phone, href: `tel:${phone?.replace(/\s/g, '')}`, note: 'Call us' },
  {
    label: 'WhatsApp',
    value: whatsapp,
    href: `https://wa.me/${whatsapp?.replace(/\D/g, '')}`,
    note: 'Message us',
  },
  {
    label: 'Office',
    value: address,
    href: `https://maps.google.com/?q=${encodeURIComponent(address ?? '')}`,
    note: 'Open in maps',
  },
  link('LinkedIn', process.env.NEXT_PUBLIC_LINKEDIN_URL, 'Follow updates'),
  link('X', process.env.NEXT_PUBLIC_X_URL, 'Short news'),
  link('GitHub', process.env.NEXT_PUBLIC_GITHUB_URL, 'Code'),
];

/** Shown until the real value is set, so the layout is complete. Never linked. */
const samples: Record<string, string> = {
  General: 'hello@example.com',
  Sales: 'sales@example.com',
  Support: 'support@example.com',
  Phone: '+91 00000 00000',
  Office: 'Your office address',
};

export const channels = configured
  .map((c) =>
    c.value || !samples[c.label] ? c : { ...c, value: samples[c.label], placeholder: true },
  )
  .filter((c) => c.value);

/** For example "your-name/30min". */
export const calLink = process.env.NEXT_PUBLIC_CAL_LINK;
export const hours = process.env.NEXT_PUBLIC_SUPPORT_HOURS;

/** Add a role here to list it on the careers page. */
export const openings: { title: string; location: string; type: string; summary: string }[] = [];
