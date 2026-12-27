import { seo } from '@/lib/seo/meta';
import { notFound } from 'next/navigation';
import { Article } from '@/components/sections/article';
import { posts } from '@/content/library';

type Props = { params: Promise<{ slug: string }> };
const find = (slug: string) => posts[slug as keyof typeof posts];

export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(posts).map((slug) => ({ slug }));

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const post = find(slug);
  return post ? seo(post.title, post.intro, `/blog/${slug}`) : {};
}

export default async function Page({ params }: Props) {
  const post = find((await params).slug);
  if (!post) notFound();
  return <Article content={post} />;
}
