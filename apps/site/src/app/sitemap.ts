import type { MetadataRoute } from 'next';
import { posts } from '@/content/library';
import { postMeta } from '@/content/post-meta';
import { features, solutions, compare } from '@/content/routes';
import { site } from '@/lib/seo/meta';

// Status and changelog are left out until they have real content (both are noindex).
const fixed = [
  '',
  'features',
  'solutions',
  'pricing',
  'about',
  'contact',
  'resources',
  'blog',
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

export default function sitemap(): MetadataRoute.Sitemap {
  const nested = Object.entries({ features, solutions, compare }).flatMap(([dir, map]) =>
    Object.keys(map).map((slug) => `${dir}/${slug}`),
  );
  const articles = Object.keys(posts)
    .filter((slug) => !postMeta[slug]?.noindex && !postMeta[slug]?.canonical)
    .map((slug) => {
      const meta = postMeta[slug];
      return { url: `${site}/blog/${slug}`, lastModified: meta?.updated ?? meta?.published };
    });
  return [...[...fixed, ...nested].map((path) => ({ url: `${site}/${path}` })), ...articles];
}
