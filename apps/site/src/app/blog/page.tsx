import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = { title: docs.blog.title, description: docs.blog.intro };

export default function Page() {
  return <Article id="blog" />;
}
