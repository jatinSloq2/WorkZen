import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo(docs.status.title, docs.status.intro, '/status');

export default function Page() {
  return <Article id="status" />;
}
