import type { MetadataRoute } from 'next';
import { features, solutions, compare } from '@/content/routes';

const base = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3001';

export default function sitemap(): MetadataRoute.Sitemap {
  const fixed = [
    '',
    'features',
    'solutions',
    'pricing',
    'about',
    'contact',
    'resources',
    'blog',
    'blog/ownership-without-micromanaging',
    'blog/a-weekly-review-that-works',
    'blog/seeing-overload-early',
    'changelog',
    'status',
    'careers',
    'integrations',
    'roadmap',
    'guides',
    'templates',
    'help',
    'faq',
    'compare',
    'security',
    'accessibility',
    'privacy',
    'terms',
    'cookies',
  ];
  const nested = Object.entries({ features, solutions, compare }).flatMap(([dir, map]) =>
    Object.keys(map).map((s) => `${dir}/${s}`),
  );
  return [...fixed, ...nested].map((path) => ({ url: `${base}/${path}` }));
}
