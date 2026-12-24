import { seo } from '@/lib/seo/meta';
import { Article } from '@/components/sections/article';
import { docs } from '@/content/pages';

export const metadata = seo(docs.accessibility.title, docs.accessibility.intro, '/accessibility');

export default function Page() {
  return <Article id="accessibility" />;
}
