import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo(docs.guides.title, docs.guides.intro, '/guides');

export default function Page() {
  return <Article id="guides" />;
}
