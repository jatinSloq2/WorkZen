import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo(docs.careers.title, docs.careers.intro, '/careers');

export default function Page() {
  return <Article id="careers" />;
}
