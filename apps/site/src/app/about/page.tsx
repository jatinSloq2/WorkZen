import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo(docs.about.title, docs.about.intro, '/about');

export default function Page() {
  return <Article id="about" />;
}
