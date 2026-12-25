import Link from 'next/link';
import { seo, jsonLd, site } from '@/lib/seo/meta';
import { notFound } from 'next/navigation';
import { BlogPost } from '@/components/sections/blog';
import { posts } from '@/content/library';

type Props = { params: Promise<{ slug: string }> };
const find = (slug: string) => posts[slug as keyof typeof posts];

export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(posts).map((slug) => ({ slug }));

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const post = find(slug);
  if (!post) return {};
  const meta = seo(post.title, post.intro, `/blog/${slug}`);
  return { ...meta, openGraph: { ...meta.openGraph, type: 'article' as const } };
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const post = find(slug);
  if (!post) notFound();
  return (
    <>
      <BlogPost slug={slug as keyof typeof posts} />
      <nav aria-label="Related reading" className="wrap py-12">
        <h2 className="display text-2xl">Related reading</h2>
        <ul className="mt-4 space-y-2">
          {[
            ...Object.entries(posts)
              .filter(([other]) => other !== slug)
              .slice(0, 3)
              .map(([other, p]) => [p.title, `/blog/${other}`]),
            ['Copy a task or project template', '/templates'],
            ['Task management in Workhuddle', '/features/task-management'],
          ].map(([label, href]) => (
            <li key={href}>
              <Link href={href!} className="underline">
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          '@type': 'BlogPosting',
          headline: post.title,
          description: post.intro,
          mainEntityOfPage: new URL(`/blog/${slug}`, site).href,
          image: new URL('/opengraph-image', site).href,
          author: { '@type': 'Organization', name: 'Workhuddle' },
          publisher: { '@type': 'Organization', name: 'Workhuddle' },
        })}
      />
    </>
  );
}
