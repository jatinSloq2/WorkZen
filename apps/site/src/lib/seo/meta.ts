export const site = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3001';

export const seo = (title: string, description: string, path: string) => ({
  title,
  description,
  alternates: { canonical: path },
  openGraph: {
    title: `${title} | Workhuddle`,
    description,
    url: path,
    siteName: 'Workhuddle',
    type: 'website' as const,
    images: ['/opengraph-image'],
  },
  twitter: {
    card: 'summary_large_image' as const,
    title: `${title} | Workhuddle`,
    description,
    images: ['/opengraph-image'],
  },
});

export const jsonLd = (data: object) => ({
  __html: JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c'),
});
