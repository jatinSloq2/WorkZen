import { seo, jsonLd, site, siteName, breadcrumbs } from '@/lib/seo/meta';
import { notFound } from 'next/navigation';
import { BlogPost } from '@/components/sections/blog';
import { ReadNext } from '@/components/sections/read-next';
import { posts } from '@/content/library';
import { postMeta } from '@/content/post-meta';
import { postFeatures } from '@/content/links';
import { features } from '@/content/routes';

type Props = { params: Promise<{ slug: string }> };
const find = (slug: string) => posts[slug as keyof typeof posts];

export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(posts).map((slug) => ({ slug }));

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const post = find(slug);
  if (!post) return {};
  const extra = postMeta[slug] ?? {};
  const meta = seo(
    extra.seoTitle ?? post.title,
    extra.description ?? post.intro,
    extra.canonical ?? `/blog/${slug}`,
  );
  const images = extra.cover
    ? [{ url: extra.cover.src, alt: extra.cover.alt }]
    : meta.openGraph.images;
  return {
    ...meta,
    openGraph: {
      ...meta.openGraph,
      type: 'article' as const,
      images,
      publishedTime: extra.published,
      modifiedTime: extra.updated,
      tags: extra.tags,
    },
    twitter: { ...meta.twitter, images },
    ...(extra.noindex ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const post = find(slug);
  if (!post) notFound();
  const extra = postMeta[slug] ?? {};
  const organization = { '@type': 'Organization', name: siteName, url: site };
  const keywords = [extra.primaryKeyword, ...(extra.secondaryKeywords ?? []), ...(extra.tags ?? [])]
    .filter(Boolean)
    .join(', ');
  return (
    <>
      <BlogPost slug={slug as keyof typeof posts} />
      <ReadNext
        title="Use this in your work"
        links={[
          ...(postFeatures[slug] ?? []).map(
            (id): [string, string] => [`${features[id]} in ${siteName}`, `/features/${id}`],
          ),
          ['Copy a task or project template', '/templates'],
        ]}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          '@graph': [
            {
              '@type': 'BlogPosting',
              headline: post.title,
              description: extra.description ?? post.intro,
              mainEntityOfPage: new URL(`/blog/${slug}`, site).href,
              image: new URL(extra.cover?.src ?? '/opengraph-image', site).href,
              author: extra.author ? { '@type': 'Person', name: extra.author } : organization,
              publisher: organization,
              datePublished: extra.published,
              dateModified: extra.updated ?? extra.published,
              keywords: keywords || undefined,
            },
            breadcrumbs([
              ['Home', '/'],
              ['Blog', '/blog'],
              [post.title, `/blog/${slug}`],
            ]),
          ],
        })}
      />
    </>
  );
}
