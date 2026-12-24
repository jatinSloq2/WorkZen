import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo(docs.roadmap.title, docs.roadmap.intro, '/roadmap');

export default function Page() {
  return <Article id="roadmap" />;
}
