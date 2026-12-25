import { features, solutions } from './routes';

const from = (base: string, map: Record<string, string>): [string, string][] =>
  Object.entries(map).map(([slug, label]) => [label, `${base}/${slug}`]);

export const menus: { label: string; links: [string, string][] }[] = [
  {
    label: 'Product',
    links: [
      ['All features', '/features'],
      ...from('/features', features),
      ['Book a demo', '/demo'],
    ],
  },
  {
    label: 'Solutions',
    links: [['All solutions', '/solutions'], ...from('/solutions', solutions)],
  },
  {
    label: 'Resources',
    links: [
      ['Resources', '/resources'],
      ['Getting started', '/getting-started'],
      ['Playbooks', '/playbooks'],
      ['Glossary', '/glossary'],
      ['Blog', '/blog'],
      ['Guides', '/guides'],
      ['Templates', '/templates'],
      ['Help center', '/help'],
      ['FAQ', '/faq'],
    ],
  },
  {
    label: 'Company',
    links: [
      ['About', '/about'],
      ['Careers', '/careers'],
      ['Partners', '/partners'],
      ['Brand', '/brand'],
      ['Trust center', '/trust'],
      ['Contact', '/contact'],
    ],
  },
];
