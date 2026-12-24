import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo(docs.cookies.title, docs.cookies.intro, '/cookies');

export default function Page() {
  return <Article id="cookies" />;
}
