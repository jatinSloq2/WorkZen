import type { MetadataRoute } from 'next';
import { posts } from '@/content/library';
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
    ...Object.keys(posts).map((slug) => `blog/${slug}`),
    'changelog',
    'status',
    'careers',
    'integrations',
    'roadmap',
    'guides',
    'templates',
    'help',
    'faq',
    'demo',
    'getting-started',
    'playbooks',
    'glossary',
    'brand',
    'partners',
    'trust',
    'acceptable-use',
    'site-map',
    'compare',
    'security',
    'accessibility',
    'privacy',
    'terms',
    'cookies',
  ];
  const nested = Object.entries({ features, solutions, compare, blog: posts }).flatMap(
    ([dir, map]) => Object.keys(map).map((s) => `${dir}/${s}`),
  );
  return [...fixed, ...nested].map((path) => ({ url: `${base}/${path}` }));
}
