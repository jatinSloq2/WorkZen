import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo(docs.blog.title, docs.blog.intro, '/blog');

export default function Page() {
  return <Article id="blog" />;
}
