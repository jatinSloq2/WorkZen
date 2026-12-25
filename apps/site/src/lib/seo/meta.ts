export const site = (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3001').replace(/\/+$/, '');
export const siteName = 'Workhuddle';
export const allowIndexing = process.env.NEXT_PUBLIC_ALLOW_INDEXING === 'true';
export const feedTypes = { 'application/rss+xml': '/rss.xml' };

export const seo = (title: string, description: string, path: string) => {
  // Titles that already name the brand must not get it appended a second time.
  const branded = title.includes(siteName);
  const full = branded ? title : `${title} | ${siteName}`;
  return {
    title: branded ? { absolute: title } : title,
    description,
    alternates: { canonical: path, types: feedTypes },
    openGraph: {
      title: full,
      description,
      url: path,
      siteName,
      type: 'website' as const,
      images: ['/opengraph-image'],
    },
    twitter: {
      card: 'summary_large_image' as const,
      title: full,
      description,
      images: ['/opengraph-image'],
    },
  };
};

export const breadcrumbs = (crumbs: [string, string][]) => ({
  '@type': 'BreadcrumbList',
  itemListElement: crumbs.map(([name, path], i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name,
    item: new URL(path, site).href,
  })),
});

export const jsonLd = (data: object) => ({
  __html: JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c'),
});
